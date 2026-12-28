// Tenant context lives in AsyncLocalStorage. The tenant ALWAYS comes from the verified JWT
// (see middleware/auth.js), never from a header or body field chosen by the client.
const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();

// store = { tenantId, role, phone? }
const runWithTenant = (store, fn) => als.run(store, fn);

function currentStore() {
  const store = als.getStore();
  if (!store) throw new Error('No tenant context: refusing to query'); // fail closed
  return store;
}

function currentTenant() {
  const store = currentStore();
  if (!store.tenantId) throw new Error('No tenant context: refusing to query');
  return store.tenantId;
}

module.exports = { runWithTenant, currentStore, currentTenant };
