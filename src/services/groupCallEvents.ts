import {Api} from 'teleproto';

export interface GroupCallEventHub {
  emitGroupCall: (update: Api.UpdateGroupCall, accountUserId?: string | null) => void;
  emitGroupCallParticipants: (
    update: Api.UpdateGroupCallParticipants,
    accountUserId?: string | null
  ) => void;
  emitGroupCallMessage: (
    update: Api.UpdateGroupCallMessage,
    accountUserId?: string | null
  ) => void;
  emitGroupCallEncryptedMessage: (
    update: Api.UpdateGroupCallEncryptedMessage,
    accountUserId?: string | null
  ) => void;
  onGroupCall: (
    cb: (update: Api.UpdateGroupCall, accountUserId?: string | null) => void
  ) => () => void;
  onGroupCallParticipants: (
    cb: (update: Api.UpdateGroupCallParticipants, accountUserId?: string | null) => void
  ) => () => void;
  onGroupCallMessage: (
    cb: (update: Api.UpdateGroupCallMessage, accountUserId?: string | null) => void
  ) => () => void;
  onGroupCallEncryptedMessage: (
    cb: (update: Api.UpdateGroupCallEncryptedMessage, accountUserId?: string | null) => void
  ) => () => void;
}

const callListeners = new Set<
  (update: Api.UpdateGroupCall, accountUserId?: string | null) => void
>();
const participantListeners = new Set<
  (update: Api.UpdateGroupCallParticipants, accountUserId?: string | null) => void
>();
const messageListeners = new Set<
  (update: Api.UpdateGroupCallMessage, accountUserId?: string | null) => void
>();
const encMessageListeners = new Set<
  (update: Api.UpdateGroupCallEncryptedMessage, accountUserId?: string | null) => void
>();

export const groupCallEvents: GroupCallEventHub = {
  emitGroupCall: (update, accountUserId) => {
    callListeners.forEach((cb) => {
      try {
        cb(update, accountUserId);
      } catch {
        // ignore listener errors
      }
    });
  },
  emitGroupCallParticipants: (update, accountUserId) => {
    participantListeners.forEach((cb) => {
      try {
        cb(update, accountUserId);
      } catch {
        // ignore listener errors
      }
    });
  },
  emitGroupCallMessage: (update, accountUserId) => {
    messageListeners.forEach((cb) => {
      try {
        cb(update, accountUserId);
      } catch {
        // ignore listener errors
      }
    });
  },
  emitGroupCallEncryptedMessage: (update, accountUserId) => {
    encMessageListeners.forEach((cb) => {
      try {
        cb(update, accountUserId);
      } catch {
        // ignore listener errors
      }
    });
  },
  onGroupCall: (cb) => {
    callListeners.add(cb);
    return () => {
      callListeners.delete(cb);
    };
  },
  onGroupCallParticipants: (cb) => {
    participantListeners.add(cb);
    return () => {
      participantListeners.delete(cb);
    };
  },
  onGroupCallMessage: (cb) => {
    messageListeners.add(cb);
    return () => {
      messageListeners.delete(cb);
    };
  },
  onGroupCallEncryptedMessage: (cb) => {
    encMessageListeners.add(cb);
    return () => {
      encMessageListeners.delete(cb);
    };
  },
};
