/**
 * Mobile API Client pointing at the Wow Music backend (apps/api).
 */

export class WowMobileApiClient {
  constructor(private baseUrl: string, private getToken: () => string | null) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = this.getToken();
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `Request failed (${res.status})`);
    }
    return res.json() as Promise<T>;
  }

  login(email: string, password: string) {
    return this.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  getHomeFeed() {
    return this.request('/api/feed/home');
  }

  updatePreferences(patch: Record<string, unknown>) {
    return this.request('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  syncPlaybackState(state: Record<string, unknown>) {
    return this.request('/api/playback/state', {
      method: 'PUT',
      body: JSON.stringify(state),
    });
  }

  getLanguages() {
    return this.request('/api/languages');
  }

  search(query: string, filters?: { genre?: string; mood?: string; language?: string }) {
    const params = new URLSearchParams({ q: query });
    if (filters?.genre) params.set('genre', filters.genre);
    if (filters?.mood) params.set('mood', filters.mood);
    if (filters?.language) params.set('language', filters.language);
    return this.request(`/api/search?${params.toString()}`);
  }
}
