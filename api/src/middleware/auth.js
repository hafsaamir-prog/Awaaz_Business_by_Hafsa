const jwt = require('jsonwebtoken');
const config = require('../config');
const { runWithTenant } = require('../tenancy/context');

// The tenant is taken ONLY from the verified JWT. Any x-tenant header / body field is ignored.
// Everything downstream of this middleware runs inside the tenant's AsyncLocalStorage context.
function requireAuth(...roles) {
  return (req, res, next) => {
    const h = req.get('authorization') || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Login required' } });
    let p;
    try { p = jwt.verify(token, config.jwtAccessSecret); }
    catch { return res.status(401).json({ error: { code: 'TOKEN_INVALID', message: 'Invalid or expired token' } }); }
    if (roles.length && !roles.includes(p.role)) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Not allowed for this role' } });
    if (p.role === 'owner' && !p.tenantId) return res.status(401).json({ error: { code: 'TOKEN_INVALID', message: 'No tenant in token' } });
    req.auth = { userId: p.sub, role: p.role, tenantId: p.tenantId, phone: p.phone };
    runWithTenant({ tenantId: p.tenantId, role: p.role, phone: p.phone }, next);
  };
}

module.exports = { requireAuth };
