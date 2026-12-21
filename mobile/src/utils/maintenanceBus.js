// mobile/src/utils/maintenanceBus.js
// Any API call that comes back "503 maintenance" tells the app here, so one full-screen page can cover every screen.
let listeners = [];
export const onMaintenanceHit = (fn) => { listeners.push(fn); return () => { listeners = listeners.filter((f) => f !== fn); }; };
export const emitMaintenanceHit = (state) => { listeners.forEach((f) => { try { f(state); } catch {} }); };
/** True for the server's maintenance reply (503 + maintenance:true). */
export const isMaintenanceError = (error) => error?.response?.status === 503 && error?.response?.data?.maintenance === true;
