import { defineStore } from 'pinia';
import { authApi, setApiToken, setCurrentUserId, type LoginPayload, type Profile, type RegisterPayload, type User } from '../api/client';

export const useAuthStore = defineStore('auth', {
  state: () => ({ user: null as User | null, initialized: false }),
  getters: { isAuthenticated: (state) => state.user !== null },
  actions: {
    async restore() {
      try {
        this.user = (await authApi.me()).user;
        setCurrentUserId(this.user.id);
      } catch {
        this.user = null;
        setApiToken(null);
        setCurrentUserId(null);
      } finally {
        this.initialized = true;
      }
    },
    async login(payload: LoginPayload) {
      const response = await authApi.login(payload);
      setApiToken(response.token);
      this.user = response.user;
      setCurrentUserId(this.user.id);
    },
    async register(payload: RegisterPayload) {
      const response = await authApi.register(payload);
      setApiToken(response.token);
      this.user = response.user;
      setCurrentUserId(this.user.id);
    },
    setProfile(profile: Profile) {
      if (this.user) this.user.profile = profile;
    },
    async logout() {
      await authApi.logout();
      setApiToken(null);
      setCurrentUserId(null);
      this.user = null;
    },
  },
});
