import { Routes } from '@angular/router';
import { authGuard, guestGuard, permissionGuard } from './core/auth/auth.guards';
import { tenantGuard } from './core/tenant/tenant.guard';
import { platformGuard } from './features/platform/platform.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./features/landing/landing.component').then(m => m.LandingComponent) },
  {
    path: 'platform',
    children: [
      { path: 'login', loadComponent: () => import('./features/platform/platform-login/platform-login.component').then(m => m.PlatformLoginComponent) },
      { path: 'forgot-password', loadComponent: () => import('./features/platform/platform-forgot-password/platform-forgot-password.component').then(m => m.PlatformForgotPasswordComponent) },
      { path: 'set-password', loadComponent: () => import('./features/platform/platform-set-password/platform-set-password.component').then(m => m.PlatformSetPasswordComponent) },
      {
        path: '',
        canActivate: [platformGuard],
        loadComponent: () => import('./features/platform/platform-shell/platform-shell.component').then(m => m.PlatformShellComponent),
        children: [
          { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
          { path: 'dashboard', loadComponent: () => import('./features/platform/platform-dashboard/platform-dashboard.component').then(m => m.PlatformDashboardComponent) },
          { path: 'subscriptions', loadComponent: () => import('./features/platform/platform-subscriptions/platform-subscriptions.component').then(m => m.PlatformSubscriptionsComponent) },
          { path: 'admins', loadComponent: () => import('./features/platform/platform-admins/platform-admins.component').then(m => m.PlatformAdminsComponent) },
          { path: 'workspaces', loadComponent: () => import('./features/platform/platform-workspaces/platform-workspaces.component').then(m => m.PlatformWorkspacesComponent) },
        ]
      },
    ]
  },
  { path: 'about', loadComponent: () => import('./features/public/about/about.component').then(m => m.AboutComponent) },
  { path: 'contact', loadComponent: () => import('./features/public/contact/contact.component').then(m => m.ContactComponent) },
  { path: 'privacy', loadComponent: () => import('./features/public/privacy/privacy.component').then(m => m.PrivacyComponent) },
  { path: 'terms', loadComponent: () => import('./features/public/terms/terms.component').then(m => m.TermsComponent) },
  { path: 'status-error', loadComponent: () => import('./features/status-error/status-error.component').then(m => m.StatusErrorComponent) },
  {
    path: ':tenant',
    canMatch: [tenantGuard],
    children: [
      { path: '', redirectTo: 'home', pathMatch: 'full' },
      {
        path: 'auth/login',
        canActivate: [guestGuard],
        loadComponent: () => import('./features/tenant/login/tenant-login.component').then(m => m.TenantLoginComponent)
      },
      {
        path: 'auth/forgot-password',
        canActivate: [guestGuard],
        loadComponent: () => import('./features/tenant/forgot-password/forgot-password.component').then(m => m.ForgotPasswordComponent)
      },
      { path: 'setup/set-password', loadComponent: () => import('./features/tenant/set-password/set-password.component').then(m => m.SetPasswordComponent) },
      // Invitation emails sent before the move still point here.
      { path: 'set-password', redirectTo: 'setup/set-password', pathMatch: 'full' },
      {
        path: 'home',
        canActivate: [authGuard],
        loadComponent: () => import('./features/tenant/shell/tenant-shell.component').then(m => m.TenantShellComponent),
        children: [
          { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
          // wide: the shell lets this page use the full width, with its cards straight on the canvas.
          { path: 'dashboard', data: { wide: true }, loadComponent: () => import('./features/tenant/dashboard/tenant-dashboard.component').then(m => m.TenantDashboardComponent) },
          { path: 'profile', loadComponent: () => import('./features/tenant/profile/profile.component').then(m => m.ProfileComponent) },
          {
            path: 'products',
            canActivate: [permissionGuard('products.view')],
            loadComponent: () => import('./features/tenant/products/products.component').then(m => m.ProductsComponent)
          },
          {
            path: 'units',
            canActivate: [permissionGuard('products.view')],
            loadComponent: () => import('./features/tenant/units/units.component').then(m => m.UnitsComponent)
          },
          {
            path: 'stock',
            canActivate: [permissionGuard('stock.view', 'stock.manage')],
            loadComponent: () => import('./features/tenant/stock/stock.component').then(m => m.StockComponent)
          },
          {
            path: 'notifications',
            canActivate: [permissionGuard('stock.view', 'stock.manage')],
            loadComponent: () => import('./features/tenant/notifications/notifications.component').then(m => m.NotificationsComponent)
          },
          {
            path: 'locations',
            canActivate: [permissionGuard('stock.view', 'stock.manage', 'locations.manage')],
            loadComponent: () => import('./features/tenant/locations/locations.component').then(m => m.LocationsComponent)
          },
          {
            path: 'new-bill',
            canActivate: [permissionGuard('bills.create')],
            loadComponent: () => import('./features/tenant/billing/new-bill.component').then(m => m.NewBillComponent)
          },
          {
            path: 'bills',
            canActivate: [permissionGuard('bills.view', 'bills.create', 'bills.void')],
            loadComponent: () => import('./features/tenant/billing/bills.component').then(m => m.BillsComponent)
          },
          {
            path: 'bills/:id',
            data: { wide: true },
            canActivate: [permissionGuard('bills.view', 'bills.create', 'bills.void')],
            loadComponent: () => import('./features/tenant/billing/bill-detail.component').then(m => m.BillDetailComponent)
          },
          {
            path: 'bills/:id/return',
            canActivate: [permissionGuard('bills.void')],
            loadComponent: () => import('./features/tenant/returns/return.component').then(m => m.ReturnComponent)
          },
          {
            path: 'returns',
            canActivate: [permissionGuard('bills.view', 'bills.create', 'bills.void')],
            loadComponent: () => import('./features/tenant/returns/returns.component').then(m => m.ReturnsComponent)
          },
          {
            path: 'returns/:id',
            canActivate: [permissionGuard('bills.view', 'bills.create', 'bills.void')],
            loadComponent: () => import('./features/tenant/returns/credit-note.component').then(m => m.CreditNoteComponent)
          },
          {
            path: 'new-quote',
            canActivate: [permissionGuard('quotes.create')],
            data: { mode: 'quote' },
            loadComponent: () => import('./features/tenant/billing/new-bill.component').then(m => m.NewBillComponent)
          },
          {
            path: 'quotes',
            canActivate: [permissionGuard('quotes.create', 'quotes.approve', 'bills.create')],
            loadComponent: () => import('./features/tenant/quotes/quotes.component').then(m => m.QuotesComponent)
          },
          {
            path: 'quotes/:id',
            canActivate: [permissionGuard('quotes.create', 'quotes.approve', 'bills.create')],
            loadComponent: () => import('./features/tenant/quotes/quote-detail.component').then(m => m.QuoteDetailComponent)
          },
          {
            path: 'credit',
            canActivate: [permissionGuard('khata.view', 'khata.collect')],
            loadComponent: () => import('./features/tenant/khata/credit.component').then(m => m.CreditComponent)
          },
          {
            path: 'credit/:id',
            canActivate: [permissionGuard('khata.view', 'khata.collect')],
            loadComponent: () => import('./features/tenant/khata/party-credit.component').then(m => m.PartyCreditComponent)
          },
          {
            path: 'referrals',
            canActivate: [permissionGuard('referrals.view', 'referrals.manage')],
            loadComponent: () => import('./features/tenant/referrals/referrals.component').then(m => m.ReferralsComponent)
          },
          {
            path: 'referrals/:id',
            canActivate: [permissionGuard('referrals.view', 'referrals.manage')],
            loadComponent: () => import('./features/tenant/referrals/party-referrals.component').then(m => m.PartyReferralsComponent)
          },
          {
            path: 'parties',
            canActivate: [permissionGuard('parties.manage')],
            loadComponent: () => import('./features/tenant/parties/parties.component').then(m => m.PartiesComponent)
          },
          {
            path: 'users',
            canActivate: [permissionGuard('users.manage')],
            loadComponent: () => import('./features/tenant/users/users.component').then(m => m.UsersComponent)
          },
          {
            path: 'roles',
            canActivate: [permissionGuard('roles.manage')],
            loadComponent: () => import('./features/tenant/roles/roles.component').then(m => m.RolesComponent)
          },
          // The old Billing page is the Business tab of Settings now.
          { path: 'billing-settings', redirectTo: 'settings/business', pathMatch: 'full' },
          {
            path: 'settings',
            canActivate: [permissionGuard('settings.manage')],
            loadComponent: () => import('./features/tenant/settings/settings-page.component').then(m => m.SettingsPageComponent),
            children: [
              { path: '', redirectTo: 'general', pathMatch: 'full' },
              { path: 'general', loadComponent: () => import('./features/tenant/settings/settings.component').then(m => m.SettingsComponent) },
              { path: 'business', loadComponent: () => import('./features/tenant/billing-settings/billing-settings.component').then(m => m.BillingSettingsComponent) },
              { path: 'regional', loadComponent: () => import('./features/tenant/settings/regional/regional-settings.component').then(m => m.RegionalSettingsComponent) },
              { path: 'documents', loadComponent: () => import('./features/tenant/settings/documents/document-settings.component').then(m => m.DocumentSettingsComponent) },
              { path: 'bill-formats', loadComponent: () => import('./features/tenant/settings/bill-formats/bill-formats-settings.component').then(m => m.BillFormatsSettingsComponent) },
              { path: 'stock', loadComponent: () => import('./features/tenant/settings/stock/stock-settings.component').then(m => m.StockSettingsComponent) },
              { path: 'security', loadComponent: () => import('./features/tenant/settings/security/security-settings.component').then(m => m.SecuritySettingsComponent) }
            ]
          },
        ]
      },
    ]
  },
  { path: '**', loadComponent: () => import('./features/not-found/not-found.component').then(m => m.NotFoundComponent) }
];
