import api from './index';
import { ApiResponse, User } from '@/types';

export const authAPI = {
  login: async (email: string, password: string): Promise<ApiResponse<{ user: User; token: string }> & { mfaRequired?: boolean; mfaEnrolled?: boolean }> => {
    const response = await api.post('/auth/login', { email, password });
    return response.data;
  },

  /** Sign in with a Google ID token (Google Identity Services). */
  google: async (idToken: string): Promise<ApiResponse<{ user: User; token: string }>> => {
    const response = await api.post('/auth/google', { idToken });
    return response.data;
  },

  /** Create a customer account (used by the company application page). */
  register: async (body: { firstName: string; lastName: string; email: string; phone: string; password: string }): Promise<any> =>
    (await api.post('/auth/register', { ...body, role: 'CUSTOMER', countryCode: 'NG' })).data,

  /** Take back a driver/courier application that has no vehicle or documents on file yet (the account becomes a customer again). */
  withdrawEarnerApplication: async (token: string): Promise<{ role: string }> =>
    (await api.post('/users/withdraw-earner-application', {}, { headers: { Authorization: `Bearer ${token}` } })).data.data,

  /** Staff two-step sign-in. Every call uses the limited token from the password step, passed explicitly. */
  mfaSetup: async (token: string): Promise<{ secret: string; otpauthUrl: string }> =>
    (await api.post('/auth/mfa/setup', {}, { headers: { Authorization: `Bearer ${token}` } })).data.data,
  mfaEnable: async (token: string, code: string): Promise<{ token: string; backupCodes: string[] }> =>
    (await api.post('/auth/mfa/enable', { code }, { headers: { Authorization: `Bearer ${token}` } })).data.data,
  mfaVerify: async (token: string, input: { code?: string; backupCode?: string }): Promise<{ token: string; via: 'app' | 'backup'; backupCodesLeft?: number }> =>
    (await api.post('/auth/mfa/verify', input, { headers: { Authorization: `Bearer ${token}` } })).data.data,
  mfaDisable: async (code: string): Promise<void> => { await api.post('/auth/mfa/disable', { code }); },

  getCurrentUser: async (): Promise<ApiResponse<{ user: User }>> => {
    const response = await api.get('/auth/me');
    return response.data;
  },

  logout: async (): Promise<void> => {
    // Implement if backend has logout endpoint
    await api.post('/auth/logout');
  },

  forgotPassword: async (email: string): Promise<ApiResponse<void>> => {
    const response = await api.post('/auth/forgot-password', { email });
    return response.data;
  },
};