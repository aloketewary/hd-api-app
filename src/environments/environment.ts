// Development settings. SUPABASE_URL and SUPABASE_ANON_KEY must point at the project that holds the fresh schema
// (supabase/migrations). The anon key is the publishable key, which is safe to ship to the browser.
export const environment = {
  production: false,
  SUPABASE_URL: 'https://wxxqgkonworbooxasjln.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_mnRpH0PjA879bkB_lLxHcw_twkqMnZ3',
  APP_BASE_URL: 'http://localhost:4200',
  // Shown on the contact page and used by its form. Replace with the real address before launch.
  CONTACT_EMAIL: 'hello@hardwaredash.example',
};
