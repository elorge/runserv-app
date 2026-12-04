// Runserv-staff API for Home-screen ads (/admin/ads).
import api from './index';
import type { Advert, AdInput, AdsList, AdDaily, AdStatus } from '@/types/ad';

const d = <T>(p: Promise<any>): Promise<T> => p.then((r) => r.data.data as T);

export const adsAdminAPI = {
  list: (status?: string) => d<AdsList>(api.get('/admin/ads', { params: status ? { status } : undefined })),
  get: (id: string, days = 30) => d<{ ad: Advert; daily: AdDaily[] }>(api.get(`/admin/ads/${id}`, { params: { days } })),
  create: (input: AdInput) => d<{ ad: Advert }>(api.post('/admin/ads', input)),
  update: (id: string, input: Partial<AdInput>) => d<{ ad: Advert }>(api.put(`/admin/ads/${id}`, input)),
  setStatus: (id: string, status: AdStatus) => d<{ ad: Advert }>(api.post(`/admin/ads/${id}/status`, { status })),
  remove: (id: string) => d<{ id: string; deleted: boolean }>(api.delete(`/admin/ads/${id}`)),
  /** Uploads the artwork and returns its https link; the link is then saved with the ad. */
  uploadImage: (file: File) => {
    const f = new FormData();
    f.append('image', file);
    return d<{ url: string }>(api.post('/admin/ads/image', f, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 }));
  },
};
