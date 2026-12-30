/**
 * Self-contained Telegram-style seamless vector doodle wallpaper pattern generator.
 * Works 100% offline (zero external CDN requests) across web and Android APK builds.
 */

const patternUrlCache = new Map<string, string>();

const DOODLE_SVG_BODY = `
  <!-- Paper plane -->
  <path d="M26 32l34-13-11 32-7-12-16-7zm16 7l18-20" transform="rotate(-12 43 32)"/>
  <!-- Chat bubble with dots -->
  <path d="M118 22h32a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8h-16l-10 8v-8h-6a8 8 0 0 1-8-8V30a8 8 0 0 1 8-8z" transform="rotate(8 134 40)"/>
  <circle cx="126" cy="38" r="1.6"/>
  <circle cx="134" cy="38" r="1.6"/>
  <circle cx="142" cy="38" r="1.6"/>
  <!-- Heart -->
  <path d="M214 48s-14-8.5-14-18.5a7.5 7.5 0 0 1 14-3.8 7.5 7.5 0 0 1 14 3.8c0 10-14 18.5-14 18.5z" transform="rotate(-15 214 36)"/>
  <!-- Star -->
  <path d="M278 24l4.5 9.2 10.1 1.5-7.3 7.1 1.7 10.1-9-4.7-9 4.7 1.7-10.1-7.3-7.1 10.1-1.5z" transform="rotate(14 278 39)"/>
  <!-- Crescent moon -->
  <path d="M68 96a15 15 0 1 0 15 19 12 12 0 1 1-15-19z" transform="rotate(-10 70 108)"/>
  <!-- Sparkles -->
  <path d="M18 118l2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5z"/>
  <path d="M300 104l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>
  <!-- Music note -->
  <path d="M150 94v26m0-26l16-4v24" transform="rotate(10 158 108)"/>
  <circle cx="146" cy="121" r="4.5" transform="rotate(10 158 108)"/>
  <circle cx="162" cy="115" r="4.5" transform="rotate(10 158 108)"/>
  <!-- Cloud -->
  <path d="M222 118h28a9 9 0 0 0 1.5-17.8 12 12 0 0 0-22.7-3.4A8.5 8.5 0 0 0 222 118z" transform="rotate(-5 236 108)"/>
  <!-- Coffee cup -->
  <path d="M24 176h24v12a10 10 0 0 1-10 10h-4a10 10 0 0 1-10-10v-12zm24 3h5a4 4 0 0 1 0 8h-5m-26 14h28" transform="rotate(12 36 188)"/>
  <path d="M31 168c0-3 2-3 2-6m7 6c0-3 2-3 2-6" transform="rotate(12 36 188)"/>
  <!-- Smile face -->
  <circle cx="116" cy="184" r="16"/>
  <circle cx="110.5" cy="180" r="1.4"/>
  <circle cx="121.5" cy="180" r="1.4"/>
  <path d="M109 189c2 4 12 4 14 0"/>
  <!-- Diamond / Gem -->
  <path d="M188 168h18l7 9-16 18-16-18zm-7 9h32m-25-9l4 9 5 18 5-18 4-9" transform="rotate(-14 197 182)"/>
  <!-- Lightning bolt -->
  <path d="M276 164l-11 19h10l-3 15 13-20h-10z" transform="rotate(10 276 181)"/>
  <!-- Camera -->
  <path d="M58 258h30a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H58a4 4 0 0 1-4-4v-18a4 4 0 0 1 4-4zm7 0l3-5h10l3 5" transform="rotate(-8 73 271)"/>
  <circle cx="73" cy="271" r="6" transform="rotate(-8 73 271)"/>
  <!-- Gift box -->
  <path d="M138 256h26v24h-26zm-3-6h32v6h-32zm16 0v30m0-30c-3-7-11-7-11-2s11 2 11 2zm0 0c3-7 11-7 11-2s-11 2-11 2z" transform="rotate(9 151 268)"/>
  <!-- Key -->
  <circle cx="222" cy="264" r="8" transform="rotate(-24 234 268)"/>
  <path d="M230 264h22m-6 0v7m-6-7v5" transform="rotate(-24 234 268)"/>
  <!-- Leaf -->
  <path d="M282 262c9-10 21-8 22 4-10 8-20 7-22-4zm0 0l14 3" transform="rotate(18 293 264)"/>
  <!-- Filler dots & sparkles -->
  <circle cx="96" cy="74" r="2.2"/>
  <circle cx="182" cy="74" r="1.8"/>
  <circle cx="256" cy="78" r="2.2"/>
  <circle cx="64" cy="146" r="2"/>
  <circle cx="144" cy="152" r="2.2"/>
  <circle cx="238" cy="152" r="1.8"/>
  <circle cx="294" cy="146" r="2"/>
  <circle cx="30" cy="228" r="2.1"/>
  <circle cx="110" cy="232" r="1.9"/>
  <circle cx="192" cy="230" r="2.2"/>
  <circle cx="268" cy="228" r="1.8"/>
  <circle cx="16" cy="298" r="1.8"/>
  <circle cx="114" cy="302" r="2"/>
  <circle cx="194" cy="300" r="1.8"/>
  <circle cx="266" cy="304" r="2.1"/>
  <path d="M92 140l1.8 4 4 1.8-4 1.8-1.8 4-1.8-4-4-1.8 4-1.8z"/>
  <path d="M262 134l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5z"/>
  <path d="M88 222l1.6 3.6 3.6 1.6-3.6 1.6-1.6 3.6-1.6-3.6-3.6-1.6 3.6-1.6z"/>
`;

const FILLER_SPARKLES = `
  <path d="M92 78l1.8 4.2 4.2 1.8-4.2 1.8-1.8 4.2-1.8-4.2-4.2-1.8 4.2-1.8z"/>
  <path d="M254 84l1.6 3.6 3.6 1.6-3.6 1.6-1.6 3.6-1.6-3.6-3.6-1.6 3.6-1.6z"/>
  <path d="M160 154l1.6 3.8 3.8 1.6-3.8 1.6-1.6 3.8-1.6-3.8-3.8-1.6 3.8-1.6z"/>
  <path d="M82 228l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5z"/>
  <path d="M242 232l1.6 3.6 3.6 1.6-3.6 1.6-1.6 3.6-1.6-3.6-3.6-1.6 3.6-1.6z"/>
  <circle cx="174" cy="24" r="1.8"/>
  <circle cx="30" cy="144" r="1.9"/>
  <circle cx="294" cy="142" r="2"/>
  <circle cx="152" cy="298" r="1.9"/>
  <circle cx="298" cy="294" r="1.7"/>
`;

// Reusable mini vector icon snippets centered around (0, 0) for crisp tiled motifs
const MOTIF_CHICK = `<circle cx="0" cy="-7" r="9.5"/><ellipse cx="0" cy="10" rx="12" ry="10"/><path d="M9-7l5-2-4 5"/><circle cx="3" cy="-9" r="1.4"/><path d="M-9 7c-5 2-4 7 1 7"/><path d="M-4 19v5m8-5v5m-6 0h4m4 0h4"/><path d="M-2-16c0-4 2-6 4-4"/>`;
const MOTIF_EGG = `<path d="M0-14c7 0 11 10 11 18a11 11 0 0 1-22 0c0-8 4-18 11-18z"/><path d="M-10 4l4-4 4 4 4-4 4 4 4-3"/>`;
const MOTIF_DUCK_FOOT = `<path d="M0 10V-4m0 0l-7-7m7 7l7-7M0-4v-9"/>`;
const MOTIF_FEATHER = `<path d="M-10 12C-8-2 2-12 12-12c0 10-10 20-22 24zm0 0l16-16m-9 9l6 1m-2-6l1 6"/>`;

const MOTIF_PENGUIN = `<path d="M0-16c8 0 12 7 12 16 0 10-4 16-12 16S-12 10-12 0c0-9 4-16 12-16z"/><ellipse cx="0" cy="4" rx="7" ry="10"/><circle cx="-4" cy="-7" r="1.4"/><circle cx="4" cy="-7" r="1.4"/><path d="M-3-2l3 3 3-3z"/><path d="M-12-1c-4 3-5 8-3 11m27-11c4 3 5 8 3 11"/><path d="M-6 15l-3 3m15-3l3 3"/>`;
const MOTIF_FISH = `<path d="M-14 0c5-7 13-7 19 0-6 7-14 7-19 0zm19 0l8-6v12l-8-6z"/><circle cx="-8" cy="-1.5" r="1.2"/>`;
const MOTIF_SNOWFLAKE = `<path d="M0-14v28M-12-7l24 14M12-7l-24 14M-3-11l3 3 3-3M-3 11l3-3 3 3M-10-4l1-4-4-1M10 4l-1 4 4 1M10-4l-1-4 4-1M-10 4l1 4-4 1"/>`;
const MOTIF_IGLOO = `<path d="M-16 10a16 16 0 0 1 32 0z"/><path d="M-5 10V3a5 5 0 0 1 10 0v7M-14 2h28M-10-6h20M0-10v6"/>`;

const MOTIF_DIAMOND = `<path d="M-10-11h20l8 9-18 19-18-19zm-8 9h36m-28-9l4 9 6 19 6-19 4-9"/>`;
const MOTIF_CRYSTAL = `<path d="M0-16l10 10-4 18-6 4-6-4-4-18zM0-16v32M-10-6l10 4 10-4"/>`;
const MOTIF_CROWN = `<path d="M-14 10l-3-16 9 7 8-11 8 11 9-7-3 16zM-14 10h28"/><circle cx="-17" cy="-8" r="1.8"/><circle cx="0" cy="-12" r="1.8"/><circle cx="17" cy="-8" r="1.8"/>`;
const MOTIF_RING = `<circle cx="0" cy="4" r="10"/><path d="M-4-6l-3-5 7-4 7 4-3 5z"/>`;

const MOTIF_SNOWMAN = `<circle cx="0" cy="-9" r="7"/><circle cx="0" cy="7" r="11"/><path d="M-8-15h16m-12 0v-6h8v6M-2-10h.1M2-10h.1M0-7l5 1M-11 4l-7-5m29 5l7-5M0 3v.1M0 7v.1M0 11v.1"/>`;
const MOTIF_MITTEN = `<path d="M-6 12V-4a7 7 0 0 1 14 0v16zM-8 12h18v4H-8zm16-8l5-4a3 3 0 0 1 4 4l-5 6"/>`;
const MOTIF_PINE = `<path d="M0-16l-10 11h6l-8 10h7l-7 8h24l-7-8h7l-8-10h6zM0 13v5"/>`;

const MOTIF_GAMEPAD = `<path d="M-11-6h22a9 9 0 0 1 8 12l-2 6a4 4 0 0 1-7 1l-3-4H-7l-3 4a4 4 0 0 1-7-1l-2-6a9 9 0 0 1 8-12z"/><path d="M-11 1h6m-3-3v6"/><circle cx="9" cy="-1" r="1.4"/><circle cx="13" cy="3" r="1.4"/>`;
const MOTIF_JOYSTICK = `<path d="M-13 6h26l2 8h-30zM0 6v-12"/><circle cx="0" cy="-10" r="5"/>`;
const MOTIF_DICE = `<rect x="-12" y="-12" width="24" height="24" rx="5"/><circle cx="-5.5" cy="-5.5" r="1.8"/><circle cx="0" cy="0" r="1.8"/><circle cx="5.5" cy="5.5" r="1.8"/><circle cx="5.5" cy="-5.5" r="1.5"/><circle cx="-5.5" cy="5.5" r="1.5"/>`;
const MOTIF_PIXEL_HEART = `<path d="M0 12L-12 0a6 6 0 0 1 8.5-8.5L0-5l3.5-3.5A6 6 0 0 1 12 0z"/>`;
const MOTIF_TROPHY = `<path d="M-9-12h18v9a9 9 0 0 1-18 0zM-9-9h-5v3a5 5 0 0 0 5 5M9-9h5v3a5 5 0 0 1-5 5M0 6v7m-7 0h14"/>`;

const MOTIF_HEART = `<path d="M0 12S-13 3.5-13-5.5a6.8 6.8 0 0 1 13-3 6.8 6.8 0 0 1 13 3C13 3.5 0 12 0 12z"/>`;
const MOTIF_HEART_ARROW = `<path d="M0 10S-11 2.5-11-5a5.8 5.8 0 0 1 11-2.5A5.8 5.8 0 0 1 11-5C11 2.5 0 10 0 10zM-16 8L16-12m-5-1l5 1-1 5"/>`;
const MOTIF_LOVE_LETTER = `<rect x="-15" y="-10" width="30" height="20" rx="3"/><path d="M-15-9l15 11L15-9"/><path d="M0 1s-4-2.8-4-5.2a2.2 2.2 0 0 1 4-1 2.2 2.2 0 0 1 4 1C4-1.8 0 1 0 1z"/>`;
const MOTIF_INFINITY = `<path d="M0 0c4-6 14-6 14 0s-10 6-14 0-14 6-14 0 10-6 14 0z"/>`;

const MOTIF_FLAME = `<path d="M0 15c-8 0-12-5-12-12 0-7 6-11 8-18 4 5 5 9 4 12 3-2 4-5 5-8 5 6 7 10 7 14 0 7-4 12-12 12z"/><path d="M0 15c-4 0-6-3-6-6 0-3 3-5 4-8 2 2 4 4 4 8 0 3-1 6-2 6z"/>`;
const MOTIF_BOLT = `<path d="M2-16L-11 2h9l-3 14 14-18h-9z"/>`;
const MOTIF_STAR = `<path d="M0-14l4.2 8.6 9.5 1.4-6.9 6.7 1.6 9.5L0 7.7l-8.4 4.5 1.6-9.5-6.9-6.7 9.5-1.4z"/>`;

const MOTIF_GIFT = `<rect x="-12" y="-4" width="24" height="18" rx="2"/><rect x="-15" y="-10" width="30" height="6" rx="1.5"/><path d="M0-10v24M0-10c-3-7-10-6-9-1s9 1 9 1zm0 0c3-7 10-6 9-1s-9 1-9 1z"/>`;
const MOTIF_BAUBLE = `<circle cx="0" cy="3" r="11"/><path d="M-4-8h8v-4h-8zM0-12v-5m-10 18c6 4 14 4 20 0M-8 8c5 3 11 3 16 0"/>`;
const MOTIF_CANDY_CANE = `<path d="M-4 14V-5a7 7 0 0 1 14 0M-4 8l6-4m-6-4l6-4m-4-5l6-2"/>`;
const MOTIF_BELL = `<path d="M-11 9h22l-3-6V-4a8 8 0 0 0-16 0v7zM-3 9a3 3 0 0 0 6 0M0-12v-4"/>`;

const MOTIF_PUMPKIN = `<ellipse cx="0" cy="2" rx="14" ry="11"/><ellipse cx="0" cy="2" rx="6" ry="11"/><path d="M0-9c0-4 2-6 5-6M-6-1l2-3 2 3M2-1l2-3 2 3M-6 6l3 2 3-2 3 2 3-2"/>`;
const MOTIF_GHOST = `<path d="M-11 13V-2a11 11 0 0 1 22 0v15l-4-3-3.5 3-3.5-3-3.5 3-3.5-3z"/><circle cx="-4" cy="-2" r="1.6"/><circle cx="4" cy="-2" r="1.6"/>`;
const MOTIF_BAT = `<path d="M0 4l-4-6-3 3-9-6c0 6 3 10 8 10l2-2 6 5 6-5 2 2c5 0 8-4 8-10l-9 6-3-3z"/>`;
const MOTIF_MOON = `<path d="M4-13a13 13 0 1 0 11 19 10.5 10.5 0 1 1-11-19z"/>`;

const MOTIF_SAKURA = `<circle cx="0" cy="0" r="3.5"/><path d="M0-3.5c-5-4-6-11 0-12 6 1 5 8 0 12zm3 2c4-5 11-5 12 1-1 5-8 4-12-1zm1.5 3.5c5 3 6 10 0 12-5-2-4-8 0-12zm-3 0c-4 4-4 10 0 12-6-2-6-8-5-12zm-4-3.5c-5 4-11 4-12-2 1-5 7-4 12 2z"/>`;
const MOTIF_PETAL = `<path d="M0-11c7 5 9 14 0 21-9-7-7-16 0-21zm0 0v15"/>`;
const MOTIF_LEAF = `<path d="M-11 11C-9-3 0-11 12-11c0 12-8 21-23 22zm0 0L6-5"/>`;
const MOTIF_BUTTERFLY = `<path d="M0-7v16M0-2C-9-13-18-4-11 3c-5 5 1 12 11 4M0-2c9-11 18-2 11 5 5 5-1 12-11 4"/>`;

const MOTIF_WAVE = `<path d="M-18 0c5-7 9-7 12 0s7 7 12 0 7-7 12 0M-18 8c5-7 9-7 12 0s7 7 12 0 7-7 12 0"/>`;
const MOTIF_SHELL = `<path d="M0 12l-13-10a14 14 0 0 1 26 0zM0 12V-9M0 12L-7-7M0 12L7-7"/>`;
const MOTIF_STARFISH = `<path d="M0-15l3.8 10.2 10.8.8-8.2 7 2.6 10.5L0 7.6l-9 5.9 2.6-10.5-8.2-7 10.8-.8z"/>`;
const MOTIF_ANCHOR = `<circle cx="0" cy="-11" r="3"/><path d="M0-8v22M-7-2h14M-12 6a12 12 0 0 0 24 0m-24 0l3 4m21-4l-3 4"/>`;

const MOTIF_PLANET = `<circle cx="0" cy="0" r="9"/><ellipse cx="0" cy="0" rx="18" ry="5" transform="rotate(-22)"/>`;
const MOTIF_ROCKET = `<path d="M0-16c6 6 7 14 6 22H-6c-1-8 0-16 6-22zM-6 2l-6 7h6M6 2l6 7H6M-3 10l3 6 3-6"/><circle cx="0" cy="-3" r="2.5"/>`;
const MOTIF_COMET = `<path d="M8-8l-20 20M12-2l-14 14M2-12l-14 14"/><circle cx="10" cy="-10" r="4"/>`;

const MOTIF_COFFEE = `<path d="M-11-6h20v11a8 8 0 0 1-8 8h-4a8 8 0 0 1-8-8zM9-3h4a3.5 3.5 0 0 1 0 7H9M-14 16h26M-5-11c0-3 2-3 2-5m6 5c0-3 2-3 2-5"/>`;
const MOTIF_DONUT = `<circle cx="0" cy="0" r="13"/><circle cx="0" cy="0" r="4.5"/><path d="M-9-5h.1M-2-9h.1M6-7h.1M8 2h.1M-6 7h.1M2 9h.1"/>`;
const MOTIF_CROISSANT = `<path d="M-15 6c0-10 8-16 15-16s15 6 15 16c-5-2-9-4-15-4s-10 2-15 4zM-7-8l3 10m11-10l-3 10M0-10v8"/>`;
const MOTIF_BEAN = `<ellipse cx="0" cy="0" rx="8" ry="11" transform="rotate(-24)"/><path d="M-3-9c3 6-3 12 2 19"/>`;

const MOTIF_NOTE = `<path d="M-4-12v22M-4-12l14-3v21"/><circle cx="-8" cy="11" r="4"/><circle cx="6" cy="8" r="4"/>`;
const MOTIF_HEADPHONES = `<path d="M-12 4v-4a12 12 0 0 1 24 0v4"/><rect x="-14" y="3" width="5" height="10" rx="2.5"/><rect x="9" y="3" width="5" height="10" rx="2.5"/>`;
const MOTIF_VINYL = `<circle cx="0" cy="0" r="13"/><circle cx="0" cy="0" r="4.5"/><path d="M-8-3a8.5 8.5 0 0 1 6-6m10 12a8.5 8.5 0 0 1-6 6"/>`;
const MOTIF_EQ = `<path d="M-10 8v-8m5 8v-16m5 16v-10m5 10v-18m5 18v-12"/>`;

const MOTIF_CAT = `<path d="M-12 10V-4l-2-10 9 6h10l9-6-2 10V10a12 12 0 0 1-24 0z"/><circle cx="-4.5" cy="1" r="1.4"/><circle cx="4.5" cy="1" r="1.4"/><path d="M-2 5l2 2 2-2m-14 0h-6m6 3l-6 2m24-5h6m-6 3l6 2"/>`;
const MOTIF_PAW = `<ellipse cx="0" cy="6" rx="7" ry="5.5"/><circle cx="-9" cy="-2" r="3"/><circle cx="-3.5" cy="-7.5" r="3"/><circle cx="3.5" cy="-7.5" r="3"/><circle cx="9" cy="-2" r="3"/>`;
const MOTIF_FROG = `<ellipse cx="0" cy="3" rx="14" ry="10"/><circle cx="-8" cy="-7" r="4.5"/><circle cx="8" cy="-7" r="4.5"/><circle cx="-8" cy="-7" r="1.3"/><circle cx="8" cy="-7" r="1.3"/><path d="M-6 5c3 3 9 3 12 0"/>`;
const MOTIF_LILY = `<path d="M13 0A13 13 0 1 1 6-11L0 0z"/>`;
const MOTIF_BEAR = `<circle cx="-10" cy="-10" r="4.5"/><circle cx="10" cy="-10" r="4.5"/><circle cx="0" cy="1" r="12"/><ellipse cx="0" cy="5" rx="4.5" ry="3.2"/><circle cx="-4.5" cy="-1.5" r="1.4"/><circle cx="4.5" cy="-1.5" r="1.4"/>`;
const MOTIF_UNICORN = `<path d="M-8 14l2-14c1-6 5-10 10-10l8 6-4 5-6-1-1 14zM2-10l5-10 2 11"/>`;

const MOTIF_CLOVER = `<circle cx="0" cy="-6" r="5"/><circle cx="0" cy="6" r="5"/><circle cx="-6" cy="0" r="5"/><circle cx="6" cy="0" r="5"/><path d="M0 9c1 4 3 7 6 8"/>`;
const MOTIF_CACTUS = `<path d="M-4 14V-11a4 4 0 0 1 8 0v25zM-4 3h-5a3 3 0 0 1-3-3v-5M4-1h5a3 3 0 0 0 3-3v-5M-10 14h20"/>`;

const MOTIF_STRAWBERRY = `<path d="M0 14C-10 8-12-4-7-8h14c5 4 3 16-7 22zM-4-8l-2-5m6 5l2-5m0 5l-5-2m5 2l5-2"/><circle cx="-4" cy="-1" r="1"/><circle cx="4" cy="-1" r="1"/><circle cx="0" cy="5" r="1"/>`;
const MOTIF_CHERRY = `<circle cx="-7" cy="7" r="6"/><circle cx="7" cy="7" r="6"/><path d="M-7 1c1-8 5-12 9-14m5 14c-1-8-3-12-5-14m0 0c4-1 7 1 8 3"/>`;
const MOTIF_CITRUS = `<circle cx="0" cy="0" r="13"/><circle cx="0" cy="0" r="10"/><path d="M0-10v20M-10 0h20M-7-7l14 14M7-7l-14 14"/>`;

const MOTIF_BALLOON = `<ellipse cx="0" cy="-4" rx="10" ry="12"/><path d="M-2 8l2 3 2-3m-2 3c-2 4 3 5 0 9"/>`;
const MOTIF_POPPER = `<path d="M-12 12L2-10l8 8zM-8 5l7 7M4-13l4-4M10-8l5-1M6-2l4 4"/>`;

const MOTIF_SUN = `<circle cx="0" cy="0" r="7"/><path d="M0-15v4M0 11v4M-15 0h4M11 0h4M-10.5-10.5l2.8 2.8M7.7 7.7l2.8 2.8M10.5-10.5l-2.8 2.8M-7.7 7.7l-2.8 2.8"/>`;
const MOTIF_RAINBOW = `<path d="M-15 9a15 15 0 0 1 30 0M-10 9a10 10 0 0 1 20 0M-5 9a5 5 0 0 1 10 0"/>`;
const MOTIF_CLOUD = `<path d="M-9 9h19a6.5 6.5 0 0 0 1-12.9 9 9 0 0 0-17-2.4A6.3 6.3 0 0 0-9 9z"/>`;

const MOTIF_HOUSE = `<path d="M-14 0L0-13 14 0M-10-3v15h20V-3M-3 12V4h6v8"/>`;
const MOTIF_BOOK = `<path d="M0-8v20M0-8c-5-4-11-3-14 0v19c3-3 9-4 14 0 5-4 11-3 14 0V-8c-3-3-9-4-14 0z"/>`;
const MOTIF_PALETTE = `<path d="M0-13a13 13 0 1 0 10 21c2-2 0-5-3-5h-1a3 3 0 0 1 0-6h3c3 0 4-2 3-4a13 13 0 0 0-12-6z"/><circle cx="-6" cy="-4" r="1.4"/><circle cx="-7" cy="3" r="1.4"/><circle cx="0" cy="-7" r="1.4"/>`;

function layoutMotifs(items: readonly string[]): string {
  const slots: Array<[number, number, number, number]> = [
    [42, 40, -12, 1.05],
    [136, 46, 10, 0.92],
    [224, 38, -16, 1.0],
    [288, 72, 14, 0.85],
    [76, 114, 14, 0.92],
    [168, 112, -8, 1.08],
    [252, 128, 12, 0.95],
    [28, 186, -10, 0.92],
    [118, 190, 15, 1.02],
    [206, 188, -14, 0.96],
    [286, 206, 9, 0.88],
    [60, 266, 12, 1.02],
    [148, 264, -12, 0.95],
    [234, 270, 16, 1.0],
  ];

  return slots
    .map(([x, y, rot, scale], i) => {
      const motif = items[i % items.length];
      return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})">${motif}</g>`;
    })
    .join('\n') + FILLER_SPARKLES;
}

const THEME_PATTERNS: Record<string, string> = {
  chick: layoutMotifs([MOTIF_CHICK, MOTIF_EGG, MOTIF_DUCK_FOOT, MOTIF_FEATHER, MOTIF_STAR]),
  penguin: layoutMotifs([MOTIF_PENGUIN, MOTIF_SNOWFLAKE, MOTIF_FISH, MOTIF_IGLOO, MOTIF_STAR]),
  diamond: layoutMotifs([MOTIF_DIAMOND, MOTIF_CRYSTAL, MOTIF_CROWN, MOTIF_RING, MOTIF_STAR]),
  snowman: layoutMotifs([MOTIF_SNOWMAN, MOTIF_SNOWFLAKE, MOTIF_MITTEN, MOTIF_PINE, MOTIF_STAR]),
  gaming: layoutMotifs([MOTIF_GAMEPAD, MOTIF_JOYSTICK, MOTIF_DICE, MOTIF_PIXEL_HEART, MOTIF_TROPHY]),
  love: layoutMotifs([MOTIF_HEART, MOTIF_HEART_ARROW, MOTIF_LOVE_LETTER, MOTIF_INFINITY, MOTIF_STAR]),
  fire: layoutMotifs([MOTIF_FLAME, MOTIF_BOLT, MOTIF_STAR, MOTIF_FLAME, MOTIF_CROWN]),
  christmas: layoutMotifs([MOTIF_PINE, MOTIF_GIFT, MOTIF_BAUBLE, MOTIF_CANDY_CANE, MOTIF_BELL, MOTIF_SNOWFLAKE]),
  halloween: layoutMotifs([MOTIF_PUMPKIN, MOTIF_GHOST, MOTIF_BAT, MOTIF_MOON, MOTIF_STAR]),
  flower: layoutMotifs([MOTIF_SAKURA, MOTIF_PETAL, MOTIF_LEAF, MOTIF_BUTTERFLY, MOTIF_HEART]),
  ocean: layoutMotifs([MOTIF_WAVE, MOTIF_SHELL, MOTIF_STARFISH, MOTIF_FISH, MOTIF_ANCHOR]),
  space: layoutMotifs([MOTIF_PLANET, MOTIF_ROCKET, MOTIF_MOON, MOTIF_COMET, MOTIF_STAR]),
  coffee: layoutMotifs([MOTIF_COFFEE, MOTIF_DONUT, MOTIF_CROISSANT, MOTIF_BEAN, MOTIF_HEART]),
  music: layoutMotifs([MOTIF_NOTE, MOTIF_HEADPHONES, MOTIF_VINYL, MOTIF_EQ, MOTIF_STAR]),
  cat: layoutMotifs([MOTIF_CAT, MOTIF_PAW, MOTIF_FISH, MOTIF_HEART, MOTIF_STAR]),
  frog: layoutMotifs([MOTIF_FROG, MOTIF_LILY, MOTIF_LEAF, MOTIF_HEART, MOTIF_STAR]),
  bear: layoutMotifs([MOTIF_BEAR, MOTIF_PAW, MOTIF_HEART, MOTIF_STAR, MOTIF_MOON]),
  unicorn: layoutMotifs([MOTIF_UNICORN, MOTIF_RAINBOW, MOTIF_STAR, MOTIF_HEART, MOTIF_CLOUD]),
  nature: layoutMotifs([MOTIF_CLOVER, MOTIF_LEAF, MOTIF_CACTUS, MOTIF_BUTTERFLY, MOTIF_SUN]),
  fruit: layoutMotifs([MOTIF_STRAWBERRY, MOTIF_CHERRY, MOTIF_CITRUS, MOTIF_LEAF, MOTIF_HEART]),
  celebrate: layoutMotifs([MOTIF_BALLOON, MOTIF_POPPER, MOTIF_GIFT, MOTIF_STAR, MOTIF_CROWN]),
  sky: layoutMotifs([MOTIF_SUN, MOTIF_RAINBOW, MOTIF_CLOUD, MOTIF_BOLT, MOTIF_STAR]),
  home: layoutMotifs([MOTIF_HOUSE, MOTIF_BOOK, MOTIF_PALETTE, MOTIF_COFFEE, MOTIF_STAR]),
  default: DOODLE_SVG_BODY,
};

const KEYWORD_MATCHERS: ReadonlyArray<{key: string; tokens: readonly string[]}> = [
  {key: 'chick', tokens: ['🐥', '🐤', '🐣', '🦆', '🦢', '🐔', '🐓', 'цыпл', 'утк', 'уточ', 'chick', 'duck', 'bird', 'hen', 'egg', 'яйц']},
  {key: 'penguin', tokens: ['🐧', 'пингв', 'penguin']},
  {key: 'diamond', tokens: ['💎', '💍', '👑', '🔮', 'алмаз', 'бриллиант', 'кристалл', 'корон', 'diamond', 'gem', 'crystal', 'jewel', 'crown']},
  {key: 'snowman', tokens: ['⛄', '☃', '❄', '🌨', '🧊', 'снегов', 'снег', 'зим', 'лед', 'лёд', 'snow', 'winter', 'ice', 'frost', 'arctic', 'cold']},
  {key: 'gaming', tokens: ['🎮', '🕹', '👾', '🎲', '🎯', '🏆', 'геймпад', 'игр', 'джойст', 'кубик', 'game', 'gaming', 'play', 'retro', 'pixel', 'arcade', 'dice']},
  {key: 'love', tokens: ['❤', '♥', '💕', '💗', '💖', '💘', '💝', '💓', '💞', '🥰', '😍', '😘', '💌', '💋', 'сердц', 'любов', 'love', 'heart', 'valentine', 'romance']},
  {key: 'fire', tokens: ['🔥', '🌶', '💥', '🧨', 'огон', 'плам', 'пожар', 'fire', 'flame', 'burn', 'hot', 'lava', 'ember']},
  {key: 'christmas', tokens: ['🎄', '🎅', '🤶', '🎁', '🔔', '🦌', 'елк', 'ёлк', 'рожд', 'новый год', 'подар', 'xmas', 'christmas', 'holiday', 'santa', 'gift', 'festive']},
  {key: 'halloween', tokens: ['🎃', '👻', '🦇', '🕷', '🕸', '💀', '☠', 'тыкв', 'призрак', 'хэллоуин', 'halloween', 'spooky', 'ghost', 'pumpkin', 'witch', 'bat']},
  {key: 'flower', tokens: ['🌸', '🌷', '🌹', '🌻', '🌼', '💐', '🌺', '🪷', 'сакур', 'цвет', 'роз', 'тюльп', 'flower', 'sakura', 'blossom', 'rose', 'floral', 'spring', 'petal']},
  {key: 'ocean', tokens: ['🌊', '🐬', '🐳', '🐋', '🐙', '🐚', '🐠', '🐟', '🐡', '🏖', '🏝', '⚓', 'океан', 'мор', 'волн', 'рыб', 'пляж', 'ocean', 'sea', 'wave', 'beach', 'marine', 'aqua', 'water', 'coral', 'shell']},
  {key: 'space', tokens: ['🌙', '🌚', '🌛', '⭐', '🌟', '🌌', '🪐', '🚀', '☄', '👽', '🛸', 'космос', 'лун', 'ночь', 'планет', 'ракет', 'space', 'moon', 'night', 'star', 'galaxy', 'cosmic', 'planet', 'rocket', 'astro', 'nebula']},
  {key: 'coffee', tokens: ['☕', '🍵', '🥐', '🍩', '🍰', '🧁', '🍫', '🍪', 'кофе', 'чай', 'слад', 'торт', 'понч', 'coffee', 'cafe', 'tea', 'sweet', 'cake', 'donut', 'latte', 'choco', 'bakery']},
  {key: 'music', tokens: ['🎵', '🎶', '🎧', '🎸', '🎹', '🎤', '🎷', '🎺', '🥁', '🪩', 'музык', 'песн', 'звук', 'диско', 'music', 'audio', 'sound', 'song', 'disco', 'melody', 'note']},
  {key: 'cat', tokens: ['🐱', '🐈', '😺', '😸', '😻', '🦁', '🐯', '🐾', 'кот', 'кош', 'лап', 'тигр', 'лев', 'cat', 'kitty', 'kitten', 'meow', 'paw', 'lion', 'tiger']},
  {key: 'frog', tokens: ['🐸', '🐢', '🦎', 'лягуш', 'жаб', 'череп', 'frog', 'toad', 'pepe', 'lily']},
  {key: 'bear', tokens: ['🐻', '🧸', '🐼', '🐨', '🐶', '🐕', '🦊', '🐰', '🐇', 'медв', 'миш', 'панд', 'соб', 'лис', 'крол', 'зайц', 'bear', 'panda', 'dog', 'fox', 'koala', 'bunny', 'rabbit']},
  {key: 'unicorn', tokens: ['🦄', '🧚', '🪄', 'единорог', 'маги', 'волш', 'unicorn', 'magic', 'fairy', 'fantasy']},
  {key: 'nature', tokens: ['🍀', '🌿', '🌴', '🌵', '🌲', '🌳', '🍃', '🦋', 'природ', 'лес', 'лист', 'кактус', 'бабоч', 'клевер', 'nature', 'forest', 'leaf', 'cactus', 'green', 'butterfly', 'clover', 'lucky', 'tropical', 'palm', 'jungle']},
  {key: 'fruit', tokens: ['🍓', '🍒', '🍋', '🍊', '🍉', '🥑', '🍑', '🍇', '🍍', '🍏', '🍎', 'ягод', 'вишн', 'лимон', 'авокад', 'фрукт', 'арбуз', 'berry', 'cherry', 'lemon', 'avocado', 'fruit', 'summer', 'orange', 'peach', 'melon']},
  {key: 'celebrate', tokens: ['🎉', '🥳', '🎊', '🎈', '🎂', '✨', '🍾', '🎆', '🎇', 'праздн', 'шар', 'торж', 'салют', 'party', 'confetti', 'balloon', 'birthday', 'sparkle', 'celebrate']},
  {key: 'sky', tokens: ['☀', '🌞', '🌈', '⚡', '☁', '🌤', '⛈', '⛅', 'солн', 'радуг', 'молни', 'облак', 'небо', 'sun', 'rainbow', 'thunder', 'lightning', 'cloud', 'sky', 'storm', 'weather']},
  {key: 'home', tokens: ['🏠', '🏡', '🛋', '🕯', '📚', '📖', '🎨', '🎭', 'дом', 'уют', 'книг', 'искусств', 'свеч', 'home', 'cozy', 'book', 'art', 'read', 'house', 'study', 'paint']},
];

function escapeXmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveThemePatternKey(emoticon?: string, title?: string): string {
  const haystack = `${emoticon ?? ''} ${title ?? ''}`.toLowerCase();
  if (!haystack.trim()) return 'default';

  for (const matcher of KEYWORD_MATCHERS) {
    for (const token of matcher.tokens) {
      if (haystack.includes(token)) {
        return matcher.key;
      }
    }
  }
  return 'unknown';
}

function buildUnknownEmoticonPatternBody(emoticon: string): string {
  const safeEmoji = escapeXmlText(emoticon.trim());
  const slots: Array<[number, number, number, number]> = [
    [42, 46, -12, 26],
    [136, 52, 12, 22],
    [224, 42, -16, 25],
    [288, 78, 14, 20],
    [76, 120, 14, 23],
    [168, 118, -8, 26],
    [252, 134, 12, 22],
    [32, 192, -10, 22],
    [118, 196, 15, 26],
    [208, 194, -14, 24],
    [286, 210, 10, 20],
    [60, 270, 12, 25],
    [150, 268, -12, 23],
    [236, 274, 16, 24],
  ];

  const glyphs = slots
    .map(
      ([x, y, rot, size]) =>
        `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle" dominant-baseline="central" transform="rotate(${rot} ${x} ${y})" stroke="none" fill="#000" fill-opacity="0.55" style="filter:grayscale(1) contrast(1.4)">${safeEmoji}</text>`
    )
    .join('\n');

  return `${glyphs}\n${FILLER_SPARKLES}`;
}

/**
 * Builds a reusable seamless 320x320 SVG doodle pattern as a data URL.
 */
export function buildTelegramPatternDataUrl(
  strokeColor: string,
  strokeWidth = 1.6
): string {
  const safeColor = strokeColor.trim() || '#ffffff';
  const key = `default|${safeColor}|${strokeWidth}`;
  const cached = patternUrlCache.get(key);
  if (cached) return cached;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320" fill="none" stroke="${safeColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${DOODLE_SVG_BODY}</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  patternUrlCache.set(key, url);
  return url;
}

/**
 * Builds a themed seamless 320x320 SVG doodle pattern tailored to a Telegram chat theme
 * (e.g. chicks, penguins, diamonds, snowmen, gamepads, hearts, space, etc.).
 */
export function buildThemedPatternDataUrl(opts: {
  emoticon?: string;
  title?: string;
  strokeColor: string;
  strokeWidth?: number;
}): string {
  const safeColor = opts.strokeColor.trim() || '#ffffff';
  const strokeWidth = opts.strokeWidth ?? 1.65;
  const patternKey = resolveThemePatternKey(opts.emoticon, opts.title);
  const cacheId =
    patternKey === 'unknown' && opts.emoticon?.trim()
      ? `emoji:${opts.emoticon.trim()}|${safeColor}|${strokeWidth}`
      : `${patternKey}|${safeColor}|${strokeWidth}`;

  const cached = patternUrlCache.get(cacheId);
  if (cached) return cached;

  const body =
    patternKey === 'unknown' && opts.emoticon?.trim()
      ? buildUnknownEmoticonPatternBody(opts.emoticon)
      : THEME_PATTERNS[patternKey] ?? DOODLE_SVG_BODY;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320" fill="none" stroke="${safeColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  patternUrlCache.set(cacheId, url);
  return url;
}

/**
 * Heuristic check whether a CSS background string represents a dark surface.
 */
export function isDarkCssBackground(css: string | undefined): boolean {
  if (!css) return true;
  const hexes = css.match(/#[0-9a-fA-F]{6}/g);
  if (!hexes || hexes.length === 0) {
    return css.includes('rgba(6,8,12') || css.includes('rgba(4,5,8') || css.includes('black');
  }
  let totalLum = 0;
  for (const hex of hexes) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    totalLum += 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return totalLum / hexes.length < 130;
}

/**
 * Returns authentic Telegram-style tinted surface background + doodle pattern URL
 * so dark/black themes never look like a flat blank black screen.
 */
export function getTelegramThemeSurface(opts: {
  isDark: boolean;
  accentHex?: string;
  bgHex?: string;
  colors?: string[];
  emoticon?: string;
  title?: string;
}): {
  backgroundCss: string;
  patternUrl: string;
  patternOpacity: number;
  patternSizePx: number;
} {
  const accent = opts.accentHex || '#54aef7';
  const baseBg = opts.bgHex || opts.colors?.[0] || (opts.isDark ? '#0b1018' : '#7ec8e3');

  if (opts.isDark) {
    return {
      backgroundCss: `radial-gradient(circle at 22% 18%, ${accent}2e 0%, transparent 58%), radial-gradient(circle at 82% 80%, ${baseBg}66 0%, transparent 62%), linear-gradient(155deg, #0c1018 0%, #050608 100%)`,
      patternUrl: buildThemedPatternDataUrl({
        emoticon: opts.emoticon,
        title: opts.title,
        strokeColor: accent,
        strokeWidth: 1.55,
      }),
      patternOpacity: 0.24,
      patternSizePx: 290,
    };
  }

  return {
    backgroundCss:
      opts.colors && opts.colors.length >= 2
        ? `linear-gradient(145deg, ${opts.colors[0]} 0%, ${opts.colors[opts.colors.length - 1]} 100%)`
        : `linear-gradient(145deg, ${baseBg} 0%, ${accent}55 100%)`,
    patternUrl: buildThemedPatternDataUrl({
      emoticon: opts.emoticon,
      title: opts.title,
      strokeColor: '#0f172a',
      strokeWidth: 1.55,
    }),
    patternOpacity: 0.14,
    patternSizePx: 290,
  };
}
