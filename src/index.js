// The package entry point: the server (to run a Veyra API) and the client
// (to talk to one) both live here.
export { createClient, VeyraError, TASKS, STYLES } from './client.js';
export { startServer } from './server.js';
