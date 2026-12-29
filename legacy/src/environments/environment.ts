// This file can be replaced during build by using the `fileReplacements` array.
// `ng build --prod` replaces `environment.ts` with `environment.prod.ts`.
// The list of file replacements can be found in `angular.json`.
export const environment = {
  production: false,
  CONFIG_LOCATION: '../assets/data/config/config.json',
  LOG_LOADER_URL: '../assets/data/config/log-loader.json',
  LOG_LEVEL: 0,
  TABLE_PAGE_SIZE: [5, 10, 25],
  SECRET_KEY: 'mySecretKey',
  MENU_LOCATION: '../assets/data/config/sidenav.menu.json',
  LOGIN_PERSISTENCE_NAME: 'userToken',
  USER_DATA_KEY: 'user_data',
  SUPABASE_URL: 'https://wxxqgkonworbooxasjln.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_mnRpH0PjA879bkB_lLxHcw_twkqMnZ3',
  APP_BASE_URL: 'http://localhost:4200',
};
/*
 * For easier debugging in development mode, you can import the following file
 * to ignore zone related error stack frames such as `zone.run`, `zoneDelegate.invokeTask`.
 *
 * This import should be commented out in production mode because it will have a negative impact
 * on performance if an error is thrown.
 */
// import 'zone.js/plugins/zone-error';  // Included with Angular CLI.
