import { createClient } from "@supabase/supabase-js";

declare global {
  interface Window {
    __DUALSTATE_CONFIG__?: {
      supabaseUrl?: string | null;
      supabasePublishableKey?: string | null;
    };
  }
}

const runtimeConfig = typeof window === "undefined" ? undefined : window.__DUALSTATE_CONFIG__;
const url = (runtimeConfig ? runtimeConfig.supabaseUrl : import.meta.env.VITE_SUPABASE_URL)?.trim();
const publishableKey = (runtimeConfig ? runtimeConfig.supabasePublishableKey : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)?.trim();

export const supabaseConfigured = Boolean(url && publishableKey);

export const supabase = supabaseConfigured
  ? createClient(url as string, publishableKey as string, {
      auth: {
        flowType: "pkce",
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

