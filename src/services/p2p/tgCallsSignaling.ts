/**
 * Pure TypeScript bridge between browser RTCPeerConnection SDP/ICE
 * and Telegram tgcalls v2 signaling JSON (ExternalSignalingConnection V1, 10.0.0).
 *
 * No native .so / libwebrtc binary required: uses standard WebRTC P2P/STUN/TURN.
 */

export interface TgCallsFingerprint {
  hash: string;
  setup: 'actpass' | 'active' | 'passive' | 'holdconn';
  fingerprint: string;
}

export interface TgCallsInitialSetupMessage {
  '@type': 'InitialSetup';
  ufrag: string;
  pwd: string;
  supportsRenomination: boolean;
  fingerprints: TgCallsFingerprint[];
}

export interface TgCallsIceCandidate {
  sdpString: string;
  mid: string;
  mline: number;
}

export interface TgCallsCandidatesMessage {
  '@type': 'Candidates';
  candidates: TgCallsIceCandidate[];
}

export interface TgCallsFeedbackType {
  type: string;
  subtype?: string;
}

export interface TgCallsPayloadType {
  id: number;
  name: string;
  clockrate: number;
  channels?: number;
  feedbackTypes: TgCallsFeedbackType[];
  parameters: Record<string, string>;
}

export interface TgCallsRtpExtension {
  id: number;
  uri: string;
}

export interface TgCallsSsrcGroup {
  semantics: string;
  ssrcs: number[];
}

export type TgCallsDirection = 'sendrecv' | 'sendonly' | 'recvonly' | 'inactive';

export interface TgCallsMediaContent {
  '@type': 'audio' | 'video';
  ssrc: number;
  ssrcGroups: TgCallsSsrcGroup[];
  payloadTypes: TgCallsPayloadType[];
  rtpExtensions: TgCallsRtpExtension[];
  isExtmapAllowMixed: boolean;
  mid?: string;
  endpoint?: string;
  direction?: TgCallsDirection;
}

export interface TgCallsNegotiateChannelsMessage {
  '@type': 'NegotiateChannels';
  exchangeId: number;
  contents: TgCallsMediaContent[];
}

export interface TgCallsOfferMidDescriptor {
  mid: string;
  kind: 'audio' | 'video' | 'application';
  protocol: string;
  fmtList: string;
}

export interface ParsedLocalSdp {
  initialSetup: TgCallsInitialSetupMessage;
  negotiateChannels: TgCallsNegotiateChannelsMessage;
}

const VALID_SETUP = new Set(['actpass', 'active', 'passive', 'holdconn']);
const VALID_DIRECTIONS = new Set<TgCallsDirection>([
  'sendrecv',
  'sendonly',
  'recvonly',
  'inactive',
]);

function splitSdpLines(sdp: string): string[] {
  return sdp
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function normalizeSetup(
  raw: unknown,
  fallback: TgCallsFingerprint['setup'] = 'actpass'
): TgCallsFingerprint['setup'] {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (VALID_SETUP.has(lower)) {
      return lower as TgCallsFingerprint['setup'];
    }
  }
  return fallback;
}

function normalizeCandidateString(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('a=')) {
    return trimmed.slice(2).trim();
  }
  return trimmed;
}

function parseFmtpParams(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const token = part.trim();
    if (!token) continue;
    const eqIdx = token.indexOf('=');
    if (eqIdx > 0) {
      const key = token.slice(0, eqIdx).trim();
      const value = token.slice(eqIdx + 1).trim();
      if (key) out[key] = value;
    } else {
      out[token] = '1';
    }
  }
  return out;
}

function formatFmtpParams(params: Record<string, string>): string {
  return Object.entries(params)
    .filter(([k]) => k.trim().length > 0)
    .map(([k, v]) => `${k}=${v}`)
    .join(';');
}

function toSafeUint32(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return Math.floor(val) >>> 0;
  }
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) {
    const n = Number(val.trim());
    if (Number.isFinite(n) && n >= 0) {
      return Math.floor(n) >>> 0;
    }
  }
  return null;
}

export function isTgCallsSignalingType(type: string): boolean {
  return (
    type === 'InitialSetup' ||
    type === 'NegotiateChannels' ||
    type === 'Candidates'
  );
}

/**
 * Extracts ordered m-line descriptors from a local offer SDP so a synthetic
 * remote answer SDP matches every local m-line (including video and DataChannel).
 */
export function extractOfferMids(sdp: string): TgCallsOfferMidDescriptor[] {
  const lines = splitSdpLines(sdp);
  const descriptors: TgCallsOfferMidDescriptor[] = [];
  let current: TgCallsOfferMidDescriptor | null = null;
  let index = 0;

  for (const line of lines) {
    if (line.startsWith('m=')) {
      if (current) descriptors.push(current);
      const parts = line.slice(2).split(/\s+/);
      const rawKind = parts[0]?.toLowerCase() ?? '';
      const protocol = parts[2] || 'UDP/TLS/RTP/SAVPF';
      const fmtList = parts.slice(3).join(' ') || (rawKind === 'application' ? 'webrtc-datachannel' : '111');
      if (rawKind === 'audio' || rawKind === 'video' || rawKind === 'application') {
        current = {
          mid: String(index),
          kind: rawKind,
          protocol,
          fmtList,
        };
      } else {
        current = null;
      }
      index += 1;
      continue;
    }
    if (current && line.startsWith('a=mid:')) {
      const mid = line.slice('a=mid:'.length).trim();
      if (mid) current.mid = mid;
    }
  }
  if (current) descriptors.push(current);
  return descriptors;
}

interface RawMediaSection {
  kind: 'audio' | 'video';
  port: number;
  lines: string[];
}

/**
 * Parses a local RTCPeerConnection SDP (offer or answer) into Telegram tgcalls v2
 * InitialSetup and NegotiateChannels JSON messages.
 */
export function parseLocalSdpForTgCalls(
  sdp: string,
  options: {
    exchangeId: number;
    includeVideo?: boolean;
    setupOverride?: TgCallsFingerprint['setup'];
  }
): ParsedLocalSdp {
  const lines = splitSdpLines(sdp);
  let sessionUfrag = '';
  let sessionPwd = '';
  let sessionExtmapAllowMixed = false;
  let sessionRenomination = false;
  let sessionSetup: TgCallsFingerprint['setup'] = 'actpass';
  const sessionFingerprints: TgCallsFingerprint[] = [];

  const mediaSections: RawMediaSection[] = [];
  let currentSection: RawMediaSection | null = null;

  for (const line of lines) {
    if (line.startsWith('m=')) {
      if (currentSection) mediaSections.push(currentSection);
      const parts = line.slice(2).split(/\s+/);
      const kind = parts[0]?.toLowerCase();
      const port = Number(parts[1] ?? '0');
      if (kind === 'audio' || kind === 'video') {
        currentSection = {kind, port: Number.isFinite(port) ? port : 0, lines: []};
      } else {
        currentSection = null;
      }
      continue;
    }

    if (currentSection) {
      currentSection.lines.push(line);
      continue;
    }

    if (line.startsWith('a=ice-ufrag:')) {
      sessionUfrag = line.slice('a=ice-ufrag:'.length).trim();
    } else if (line.startsWith('a=ice-pwd:')) {
      sessionPwd = line.slice('a=ice-pwd:'.length).trim();
    } else if (line.startsWith('a=extmap-allow-mixed')) {
      sessionExtmapAllowMixed = true;
    } else if (line.startsWith('a=ice-options:')) {
      if (line.toLowerCase().includes('renomination')) {
        sessionRenomination = true;
      }
    } else if (line.startsWith('a=setup:')) {
      sessionSetup = normalizeSetup(line.slice('a=setup:'.length), sessionSetup);
    } else if (line.startsWith('a=fingerprint:')) {
      const rest = line.slice('a=fingerprint:'.length).trim();
      const sp = rest.indexOf(' ');
      if (sp > 0) {
        sessionFingerprints.push({
          hash: rest.slice(0, sp).trim().toLowerCase(),
          setup: sessionSetup,
          fingerprint: rest.slice(sp + 1).trim(),
        });
      }
    }
  }
  if (currentSection) mediaSections.push(currentSection);

  const includeVideo = options.includeVideo !== false;
  let ufrag = sessionUfrag;
  let pwd = sessionPwd;
  let setup: TgCallsFingerprint['setup'] = options.setupOverride ?? sessionSetup;
  const fingerprints: TgCallsFingerprint[] = sessionFingerprints.map((fp) => ({
    ...fp,
    setup: options.setupOverride ?? fp.setup,
  }));

  const contents: TgCallsMediaContent[] = [];

  for (const sec of mediaSections) {
    if (sec.port === 0) continue;
    if (sec.kind === 'video' && !includeVideo) continue;

    let mid: string | undefined;
    let direction: TgCallsDirection = 'sendrecv';
    let extmapAllowMixed = sessionExtmapAllowMixed;
    let sectionSetup: TgCallsFingerprint['setup'] = setup;

    const payloadMap = new Map<number, TgCallsPayloadType>();
    const payloadOrder: number[] = [];
    const rtpExtensions: TgCallsRtpExtension[] = [];
    const ssrcGroups: TgCallsSsrcGroup[] = [];
    const ssrcs: number[] = [];
    const pendingFmtp = new Map<number, Record<string, string>>();
    const pendingFeedback = new Map<number, TgCallsFeedbackType[]>();

    for (const line of sec.lines) {
      if (line.startsWith('a=ice-ufrag:')) {
        if (!ufrag) ufrag = line.slice('a=ice-ufrag:'.length).trim();
      } else if (line.startsWith('a=ice-pwd:')) {
        if (!pwd) pwd = line.slice('a=ice-pwd:'.length).trim();
      } else if (line.startsWith('a=setup:')) {
        sectionSetup = normalizeSetup(line.slice('a=setup:'.length), sectionSetup);
        if (!options.setupOverride) setup = sectionSetup;
      } else if (line.startsWith('a=fingerprint:')) {
        if (fingerprints.length === 0) {
          const rest = line.slice('a=fingerprint:'.length).trim();
          const sp = rest.indexOf(' ');
          if (sp > 0) {
            fingerprints.push({
              hash: rest.slice(0, sp).trim().toLowerCase(),
              setup: options.setupOverride ?? sectionSetup,
              fingerprint: rest.slice(sp + 1).trim(),
            });
          }
        }
      } else if (line.startsWith('a=ice-options:')) {
        if (line.toLowerCase().includes('renomination')) {
          sessionRenomination = true;
        }
      } else if (line.startsWith('a=extmap-allow-mixed')) {
        extmapAllowMixed = true;
      } else if (line.startsWith('a=mid:')) {
        mid = line.slice('a=mid:'.length).trim();
      } else if (
        line === 'a=sendrecv' ||
        line === 'a=sendonly' ||
        line === 'a=recvonly' ||
        line === 'a=inactive'
      ) {
        direction = line.slice(2) as TgCallsDirection;
      } else if (line.startsWith('a=rtpmap:')) {
        const m = /^a=rtpmap:(\d+)\s+([^/\s]+)\/(\d+)(?:\/(\d+))?/i.exec(line);
        if (m) {
          const id = Number(m[1]);
          const name = m[2];
          const clockrate = Number(m[3]);
          const channels = m[4] ? Number(m[4]) : undefined;
          const pt: TgCallsPayloadType = {
            id,
            name,
            clockrate,
            feedbackTypes: pendingFeedback.get(id) ?? [],
            parameters: pendingFmtp.get(id) ?? {},
          };
          if (channels !== undefined && Number.isFinite(channels)) {
            pt.channels = channels;
          }
          if (!payloadMap.has(id)) payloadOrder.push(id);
          payloadMap.set(id, pt);
        }
      } else if (line.startsWith('a=fmtp:')) {
        const m = /^a=fmtp:(\d+)\s+(.+)$/i.exec(line);
        if (m) {
          const id = Number(m[1]);
          const parsed = parseFmtpParams(m[2]);
          const existing = payloadMap.get(id);
          if (existing) {
            existing.parameters = {...existing.parameters, ...parsed};
          } else {
            pendingFmtp.set(id, {...(pendingFmtp.get(id) ?? {}), ...parsed});
          }
        }
      } else if (line.startsWith('a=rtcp-fb:')) {
        const m = /^a=rtcp-fb:(\d+)\s+(\S+)(?:\s+(\S+))?/i.exec(line);
        if (m) {
          const id = Number(m[1]);
          const fb: TgCallsFeedbackType = m[3]
            ? {type: m[2], subtype: m[3]}
            : {type: m[2]};
          const existing = payloadMap.get(id);
          if (existing) {
            existing.feedbackTypes.push(fb);
          } else {
            const list = pendingFeedback.get(id) ?? [];
            list.push(fb);
            pendingFeedback.set(id, list);
          }
        }
      } else if (line.startsWith('a=extmap:')) {
        const m = /^a=extmap:(\d+)(?:\/[a-z]+)?\s+(\S+)/i.exec(line);
        if (m) {
          rtpExtensions.push({
            id: Number(m[1]),
            uri: m[2],
          });
        }
      } else if (line.startsWith('a=ssrc-group:')) {
        const parts = line.slice('a=ssrc-group:'.length).trim().split(/\s+/);
        if (parts.length >= 2) {
          const semantics = parts[0];
          const groupSsrcs = parts
            .slice(1)
            .map((s) => toSafeUint32(s))
            .filter((n): n is number => n !== null && n > 0);
          if (groupSsrcs.length > 0) {
            ssrcGroups.push({semantics, ssrcs: groupSsrcs});
          }
        }
      } else if (line.startsWith('a=ssrc:')) {
        const m = /^a=ssrc:(\d+)\b/.exec(line);
        if (m) {
          const ssrcVal = toSafeUint32(m[1]);
          if (ssrcVal !== null && ssrcVal > 0 && !ssrcs.includes(ssrcVal)) {
            ssrcs.push(ssrcVal);
          }
        }
      }
    }

    const payloadTypes = payloadOrder
      .map((id) => payloadMap.get(id))
      .filter((pt): pt is TgCallsPayloadType => Boolean(pt));

    const primarySsrc = ssrcs[0] ?? ssrcGroups[0]?.ssrcs[0] ?? 0;

    contents.push({
      '@type': sec.kind,
      ssrc: primarySsrc,
      ssrcGroups,
      payloadTypes,
      rtpExtensions,
      isExtmapAllowMixed: extmapAllowMixed,
      ...(mid ? {mid} : {}),
      direction,
    });
  }

  // Ensure DTLS setup field on every fingerprint matches requested role
  const normalizedFingerprints = fingerprints.map((fp) => ({
    hash: fp.hash,
    setup: options.setupOverride ?? fp.setup ?? setup,
    fingerprint: fp.fingerprint,
  }));

  return {
    initialSetup: {
      '@type': 'InitialSetup',
      ufrag,
      pwd,
      supportsRenomination: sessionRenomination || true,
      fingerprints: normalizedFingerprints,
    },
    negotiateChannels: {
      '@type': 'NegotiateChannels',
      exchangeId: Math.floor(Math.abs(options.exchangeId)) >>> 0,
      contents,
    },
  };
}

export function buildTgCallsCandidateMessage(
  candidate: RTCIceCandidate
): TgCallsCandidatesMessage | null {
  const sdpString = normalizeCandidateString(candidate.candidate || '');
  if (!sdpString) return null;
  return {
    '@type': 'Candidates',
    candidates: [
      {
        sdpString,
        mid: candidate.sdpMid ?? '0',
        mline: candidate.sdpMLineIndex ?? 0,
      },
    ],
  };
}

export function buildTgCallsCandidatesBatch(
  candidates: RTCIceCandidateInit[]
): TgCallsCandidatesMessage | null {
  const items: TgCallsIceCandidate[] = [];
  for (const c of candidates) {
    const sdpString = typeof c.candidate === 'string' ? normalizeCandidateString(c.candidate) : '';
    if (!sdpString) continue;
    items.push({
      sdpString,
      mid: typeof c.sdpMid === 'string' ? c.sdpMid : '0',
      mline: typeof c.sdpMLineIndex === 'number' && Number.isFinite(c.sdpMLineIndex) ? c.sdpMLineIndex : 0,
    });
  }
  if (items.length === 0) return null;
  return {
    '@type': 'Candidates',
    candidates: items,
  };
}

export function parseIncomingInitialSetup(
  msg: Record<string, unknown>
): TgCallsInitialSetupMessage | null {
  if (msg['@type'] !== 'InitialSetup') return null;
  const ufrag = typeof msg.ufrag === 'string' ? msg.ufrag.trim() : '';
  const pwd = typeof msg.pwd === 'string' ? msg.pwd.trim() : '';
  const rawFps = Array.isArray(msg.fingerprints) ? msg.fingerprints : [];
  const fingerprints: TgCallsFingerprint[] = [];
  for (const item of rawFps) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const hash = typeof rec.hash === 'string' ? rec.hash.trim().toLowerCase() : 'sha-256';
    const fingerprint = typeof rec.fingerprint === 'string' ? rec.fingerprint.trim() : '';
    if (!fingerprint) continue;
    fingerprints.push({
      hash,
      setup: normalizeSetup(rec.setup, 'actpass'),
      fingerprint,
    });
  }
  if (!ufrag || !pwd || fingerprints.length === 0) return null;
  return {
    '@type': 'InitialSetup',
    ufrag,
    pwd,
    supportsRenomination: Boolean(msg.supportsRenomination),
    fingerprints,
  };
}

export function parseIncomingNegotiateChannels(
  msg: Record<string, unknown>
): TgCallsNegotiateChannelsMessage | null {
  if (msg['@type'] !== 'NegotiateChannels') return null;
  const exchangeId =
    typeof msg.exchangeId === 'number' && Number.isFinite(msg.exchangeId)
      ? msg.exchangeId
      : typeof msg.exchangeId === 'string' && /^\d+$/.test(msg.exchangeId)
        ? Number(msg.exchangeId)
        : 0;
  const rawContents = Array.isArray(msg.contents) ? msg.contents : [];
  const contents: TgCallsMediaContent[] = [];

  for (const item of rawContents) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawKind =
      typeof rec['@type'] === 'string'
        ? rec['@type'].toLowerCase()
        : typeof rec.type === 'string'
          ? rec.type.toLowerCase()
          : typeof rec.media === 'string'
            ? rec.media.toLowerCase()
            : '';
    if (rawKind !== 'audio' && rawKind !== 'video') continue;

    const ssrc = toSafeUint32(rec.ssrc) ?? 0;

    const ssrcGroups: TgCallsSsrcGroup[] = [];
    if (Array.isArray(rec.ssrcGroups)) {
      for (const g of rec.ssrcGroups) {
        if (!g || typeof g !== 'object') continue;
        const gre = g as Record<string, unknown>;
        const semantics = typeof gre.semantics === 'string' ? gre.semantics.trim() : '';
        const rawSsrcs = Array.isArray(gre.ssrcs) ? gre.ssrcs : [];
        const ssrcs = rawSsrcs
          .map((s) => toSafeUint32(s))
          .filter((n): n is number => n !== null && n > 0);
        if (semantics && ssrcs.length > 0) {
          ssrcGroups.push({semantics, ssrcs});
        }
      }
    }

    const payloadTypes: TgCallsPayloadType[] = [];
    const seenPt = new Set<number>();
    if (Array.isArray(rec.payloadTypes)) {
      for (const pt of rec.payloadTypes) {
        if (!pt || typeof pt !== 'object') continue;
        const pre = pt as Record<string, unknown>;
        const id = toSafeUint32(pre.id);
        const name = typeof pre.name === 'string' ? pre.name.trim() : '';
        const clockrate = toSafeUint32(pre.clockrate);
        if (id === null || !name || clockrate === null || clockrate === 0 || seenPt.has(id)) {
          continue;
        }
        seenPt.add(id);

        const channels = toSafeUint32(pre.channels);
        const feedbackTypes: TgCallsFeedbackType[] = [];
        if (Array.isArray(pre.feedbackTypes)) {
          for (const fb of pre.feedbackTypes) {
            if (!fb || typeof fb !== 'object') continue;
            const fre = fb as Record<string, unknown>;
            const type = typeof fre.type === 'string' ? fre.type.trim() : '';
            if (!type) continue;
            const subtype = typeof fre.subtype === 'string' ? fre.subtype.trim() : undefined;
            feedbackTypes.push(subtype ? {type, subtype} : {type});
          }
        }

        const parameters: Record<string, string> = {};
        if (pre.parameters && typeof pre.parameters === 'object' && !Array.isArray(pre.parameters)) {
          for (const [k, v] of Object.entries(pre.parameters as Record<string, unknown>)) {
            if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
              parameters[k] = String(v);
            }
          }
        }

        payloadTypes.push({
          id,
          name,
          clockrate,
          ...(channels !== null && channels > 0 ? {channels} : {}),
          feedbackTypes,
          parameters,
        });
      }
    }

    if (payloadTypes.length === 0) continue;

    const rtpExtensions: TgCallsRtpExtension[] = [];
    const seenExt = new Set<number>();
    if (Array.isArray(rec.rtpExtensions)) {
      for (const ext of rec.rtpExtensions) {
        if (!ext || typeof ext !== 'object') continue;
        const ere = ext as Record<string, unknown>;
        const id = toSafeUint32(ere.id);
        const uri = typeof ere.uri === 'string' ? ere.uri.trim() : '';
        if (id === null || !uri || seenExt.has(id)) continue;
        seenExt.add(id);
        rtpExtensions.push({id, uri});
      }
    }

    const rawDir = typeof rec.direction === 'string' ? rec.direction.trim().toLowerCase() : '';
    const direction: TgCallsDirection | undefined = VALID_DIRECTIONS.has(rawDir as TgCallsDirection)
      ? (rawDir as TgCallsDirection)
      : undefined;

    contents.push({
      '@type': rawKind,
      ssrc,
      ssrcGroups,
      payloadTypes,
      rtpExtensions,
      isExtmapAllowMixed: rec.isExtmapAllowMixed !== false,
      ...(typeof rec.mid === 'string' && rec.mid.trim() ? {mid: rec.mid.trim()} : {}),
      ...(typeof rec.endpoint === 'string' && rec.endpoint.trim()
        ? {endpoint: rec.endpoint.trim()}
        : {}),
      ...(direction ? {direction} : {}),
    });
  }

  if (contents.length === 0) return null;
  return {
    '@type': 'NegotiateChannels',
    exchangeId,
    contents,
  };
}

export function parseIncomingCandidatesMessage(
  msg: Record<string, unknown>
): RTCIceCandidateInit[] {
  if (msg['@type'] !== 'Candidates') return [];
  const rawList = Array.isArray(msg.candidates) ? msg.candidates : [];
  const out: RTCIceCandidateInit[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawSdp =
      typeof rec.sdpString === 'string'
        ? rec.sdpString
        : typeof rec.sdp === 'string'
          ? rec.sdp
          : typeof rec.candidate === 'string'
            ? rec.candidate
            : '';
    const candidate = normalizeCandidateString(rawSdp);
    if (!candidate) continue;
    const rawMid =
      typeof rec.mid === 'string'
        ? rec.mid.trim()
        : typeof rec.sdpMid === 'string'
          ? rec.sdpMid.trim()
          : '';
    const rawMline =
      typeof rec.mline === 'number' && Number.isFinite(rec.mline)
        ? Math.max(0, Math.floor(rec.mline))
        : typeof rec.sdpMLineIndex === 'number' && Number.isFinite(rec.sdpMLineIndex)
          ? Math.max(0, Math.floor(rec.sdpMLineIndex))
          : 0;
    out.push({
      candidate,
      sdpMid: rawMid || String(rawMline),
      sdpMLineIndex: rawMline,
    });
  }
  return out;
}

function appendMediaContentLines(
  lines: string[],
  content: TgCallsMediaContent,
  mid: string,
  setup: TgCallsInitialSetupMessage,
  dtlsSetupRole: TgCallsFingerprint['setup'],
  streamId: string,
  cname: string
): void {
  const ptIds = content.payloadTypes.map((p) => String(p.id)).join(' ');
  lines.push(`m=${content['@type']} 9 UDP/TLS/RTP/SAVPF ${ptIds}`);
  lines.push('c=IN IP4 0.0.0.0');
  lines.push('a=rtcp:9 IN IP4 0.0.0.0');
  lines.push(`a=ice-ufrag:${setup.ufrag}`);
  lines.push(`a=ice-pwd:${setup.pwd}`);
  lines.push('a=ice-options:trickle');
  for (const fp of setup.fingerprints) {
    lines.push(`a=fingerprint:${fp.hash} ${fp.fingerprint}`);
  }
  lines.push(`a=setup:${dtlsSetupRole}`);
  lines.push(`a=mid:${mid}`);
  for (const ext of content.rtpExtensions) {
    lines.push(`a=extmap:${ext.id} ${ext.uri}`);
  }
  lines.push(`a=${content.direction ?? 'sendrecv'}`);
  lines.push('a=rtcp-mux');
  if (content['@type'] === 'video') {
    lines.push('a=rtcp-rsize');
  }

  for (const pt of content.payloadTypes) {
    const channelsSuffix =
      content['@type'] === 'audio' && pt.channels !== undefined && pt.channels > 0
        ? `/${pt.channels}`
        : '';
    lines.push(`a=rtpmap:${pt.id} ${pt.name}/${pt.clockrate}${channelsSuffix}`);
    for (const fb of pt.feedbackTypes) {
      lines.push(fb.subtype ? `a=rtcp-fb:${pt.id} ${fb.type} ${fb.subtype}` : `a=rtcp-fb:${pt.id} ${fb.type}`);
    }
    const fmtp = formatFmtpParams(pt.parameters);
    if (fmtp) {
      lines.push(`a=fmtp:${pt.id} ${fmtp}`);
    }
  }

  const emittedSsrcs = new Set<number>();
  for (const group of content.ssrcGroups) {
    if (group.ssrcs.length === 0) continue;
    lines.push(`a=ssrc-group:${group.semantics} ${group.ssrcs.join(' ')}`);
    for (const s of group.ssrcs) {
      if (!emittedSsrcs.has(s)) emittedSsrcs.add(s);
    }
  }
  if (content.ssrc > 0 && !emittedSsrcs.has(content.ssrc)) {
    emittedSsrcs.add(content.ssrc);
  }
  const trackId = `${streamId}-${content['@type']}-${mid}`;
  for (const s of emittedSsrcs) {
    lines.push(`a=ssrc:${s} cname:${cname}`);
    lines.push(`a=ssrc:${s} msid:${streamId} ${trackId}`);
  }
}

/**
 * Reconstructs a valid WebRTC SDP (offer or answer) from Telegram tgcalls v2
 * InitialSetup + NegotiateChannels messages.
 */
export function buildRemoteSdpFromTgCalls(
  setup: TgCallsInitialSetupMessage,
  channels: TgCallsNegotiateChannelsMessage,
  options: {
    isOffer: boolean;
    sessionId: string;
    sessionVersion: number;
    localOfferMids?: TgCallsOfferMidDescriptor[];
  }
): {sdp: string; mids: Array<{mid: string; kind: 'audio' | 'video'; mline: number}>} {
  const peerSetup = setup.fingerprints[0]?.setup ?? 'actpass';
  let dtlsSetupRole: TgCallsFingerprint['setup'];
  if (options.isOffer) {
    // JSEP offer accepts actpass/active/passive; default to actpass when peer did not specify
    dtlsSetupRole = peerSetup === 'holdconn' ? 'actpass' : peerSetup;
  } else {
    // JSEP answer MUST be active or passive (never actpass)
    dtlsSetupRole = peerSetup === 'passive' ? 'passive' : 'active';
  }

  const streamId = 'tgcalls-stream';
  const cname = 'tgcalls-cname';
  const allowMixed = channels.contents.some((c) => c.isExtmapAllowMixed);

  const orderedEntries: Array<{
    mid: string;
    kind: 'audio' | 'video' | 'application';
    content?: TgCallsMediaContent;
    rejectedDesc?: TgCallsOfferMidDescriptor;
  }> = [];

  if (!options.isOffer && options.localOfferMids && options.localOfferMids.length > 0) {
    const remainingAudio = channels.contents.filter((c) => c['@type'] === 'audio');
    const remainingVideo = channels.contents.filter((c) => c['@type'] === 'video');
    for (const desc of options.localOfferMids) {
      if (desc.kind === 'audio' && remainingAudio.length > 0) {
        orderedEntries.push({
          mid: desc.mid,
          kind: 'audio',
          content: remainingAudio.shift()!,
        });
      } else if (desc.kind === 'video' && remainingVideo.length > 0) {
        orderedEntries.push({
          mid: desc.mid,
          kind: 'video',
          content: remainingVideo.shift()!,
        });
      } else {
        // Keep m-line count/mid order identical to local offer (rejected port 0)
        orderedEntries.push({
          mid: desc.mid,
          kind: desc.kind,
          rejectedDesc: desc,
        });
      }
    }
  } else {
    channels.contents.forEach((content, idx) => {
      const mid = content.mid ?? String(idx);
      orderedEntries.push({
        mid,
        kind: content['@type'],
        content,
      });
    });
  }

  const bundleMids = orderedEntries
    .filter((entry) => Boolean(entry.content))
    .map((entry) => entry.mid);

  const lines: string[] = [
    'v=0',
    `o=- ${options.sessionId} ${Math.max(1, options.sessionVersion)} IN IP4 127.0.0.1`,
    's=-',
    't=0 0',
  ];
  if (bundleMids.length > 0) {
    lines.push(`a=group:BUNDLE ${bundleMids.join(' ')}`);
  }
  if (allowMixed) {
    lines.push('a=extmap-allow-mixed');
  }
  lines.push(`a=msid-semantic: WMS ${streamId}`);

  const resolvedMids: Array<{mid: string; kind: 'audio' | 'video'; mline: number}> = [];

  orderedEntries.forEach((entry, mline) => {
    if (entry.content) {
      appendMediaContentLines(
        lines,
        entry.content,
        entry.mid,
        setup,
        dtlsSetupRole,
        streamId,
        cname
      );
      resolvedMids.push({
        mid: entry.mid,
        kind: entry.content['@type'],
        mline,
      });
    } else if (entry.rejectedDesc) {
      const d = entry.rejectedDesc;
      lines.push(`m=${d.kind} 0 ${d.protocol} ${d.fmtList}`);
      lines.push('c=IN IP4 0.0.0.0');
      lines.push(`a=mid:${d.mid}`);
      lines.push('a=inactive');
    }
  });

  return {
    sdp: `${lines.join('\r\n')}\r\n`,
    mids: resolvedMids,
  };
}
