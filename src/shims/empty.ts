
// Empty browser shim for Node-only modules referenced conditionally by GramJS.
export const existsSync = () => false;
export const readFileSync = () => '';
export const writeFileSync = () => {};
export const mkdirSync = () => {};
export const statSync = () => ({isFile: () => false, isDirectory: () => false, size: 0});
export const createReadStream = () => {
  throw new Error('fs.createReadStream is unavailable in browser');
};
export const createWriteStream = () => {
  throw new Error('fs.createWriteStream is unavailable in browser');
};
export const promises = {
  readFile: async () => '',
  writeFile: async () => {},
  stat: async () => ({isFile: () => false, isDirectory: () => false, size: 0}),
};

export class Socket {
  connect() {
    throw new Error('net.Socket is unavailable in browser');
  }
}

export class LocalStorage {
  getItem() {
    return null;
  }
  setItem() {}
  removeItem() {}
}

export const SocksClient = {
  createConnection: async () => {
    throw new Error('socks is unavailable in browser');
  },
};

export default {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  statSync,
  createReadStream,
  createWriteStream,
  promises,
  Socket,
  LocalStorage,
  SocksClient,
};
