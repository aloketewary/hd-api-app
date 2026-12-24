# Requirements Document

## Introduction

HardwareDash is an Angular app that talks directly to Supabase. This feature adds a first-run setup, similar to a WordPress installer. On the first launch, the app shows a Setup Wizard that stores the company name and creates the first admin account. The admin must confirm the account email before setup completes. After setup finishes, the app shows the Login Page.

Each installed app serves one customer, so one Supabase project holds one company. Setup state lives in an App Settings Table in that project. Only someone who holds the Setup Code can start setup, so a stranger who finds the URL cannot claim the admin role.

## Glossary

- **App**: The HardwareDash Angular application.
- **Setup Wizard**: The first-run screen that collects company and admin details, and drives the confirmation and completion steps.
- **Setup Status**: A boolean that is true once setup has completed.
- **Setup Code**: A random secret that the operator generates once in the Supabase SQL editor and enters in the Setup Wizard. Only its SHA-256 hash is stored.
- **App Settings Table**: The Supabase table `app_settings` that stores Setup Status, the company name, the Setup Code hash, and pending setup details.
- **Pending Setup**: The admin email, admin full name, and request time saved by the Begin Setup Function until the Complete Setup Function finishes.
- **Begin Setup Function**: The Supabase database function that checks the Setup Code and stores a Pending Setup.
- **Complete Setup Function**: The Supabase database function that creates the admin records and marks setup complete, in one transaction.
- **Setup Code Generator**: The Supabase database function that creates a new Setup Code and returns the plaintext value once. Only the database owner can call it.
- **Status Function**: The Supabase database function that returns Setup Status to anonymous callers.
- **Admin Role**: The role named `ROLE_ADMIN` in the `roles` table, linked to a user through `user_roles`.
- **Public User Row**: The matching row in the `users` table for a Supabase Auth account.
- **Supabase Auth**: The Supabase service that stores login credentials, sends confirmation emails, and issues sessions.
- **Login Page**: The existing login screen under `/auth`.
- **Setup Migration**: The SQL file that creates the App Settings Table, the functions, and the access rules, and removes the password column from `users`.

## Requirements

### Requirement 1: Choose the first screen

**User Story:** As a store owner opening the app for the first time, I want the Setup Wizard shown until setup is finished, so that I can create my admin account before anyone logs in.

#### Acceptance Criteria

1. WHEN the App starts and Setup Status is false, THE App SHALL show the Setup Wizard instead of the Login Page.
2. WHEN the App starts, Setup Status is true, and no session exists, THE App SHALL show the Login Page.
3. IF a visitor opens the Setup Wizard route after Setup Status is true, THEN THE App SHALL redirect the visitor to the Login Page.
4. IF the App cannot read Setup Status, THEN THE App SHALL show an error with a retry action and SHALL NOT show the Setup Wizard or the Login Page.

### Requirement 2: Validate setup input

**User Story:** As a store owner, I want clear field errors on the Setup Wizard, so that I can fix mistakes before anything is created.

#### Acceptance Criteria

1. WHEN the user submits the Setup Wizard with an empty required field, THE Setup Wizard SHALL show an inline required-field error for each empty field. The required fields are Setup Code, company name, admin full name, admin email, password, and confirm password.
2. WHILE any field on the Setup Wizard is invalid, THE Setup Wizard SHALL NOT call the Begin Setup Function or Supabase Auth.
3. WHEN the admin email is not a valid email address, THE Setup Wizard SHALL show an invalid-email error.
4. WHEN the password has fewer than 8 characters, THE Setup Wizard SHALL show a password-length error.
5. WHEN the confirm password differs from the password, THE Setup Wizard SHALL show a password-mismatch error.

### Requirement 3: Gate setup with the Setup Code

**User Story:** As the store owner, I want only the person holding my Setup Code to start setup, so that a stranger who finds the app URL cannot become the admin.

#### Acceptance Criteria

1. THE App Settings Table SHALL store only a SHA-256 hash of the Setup Code.
2. WHEN the user submits valid setup input, THE Setup Wizard SHALL call the Begin Setup Function with the Setup Code, company name, admin full name, and admin email before it creates any Supabase Auth account.
3. IF the Begin Setup Function rejects the request, THEN THE Setup Wizard SHALL show the error message and SHALL NOT create any Supabase Auth account.
4. WHILE Setup Status is true, THE Begin Setup Function SHALL reject every request and store nothing.
5. THE Setup Code Generator SHALL be callable only by the database owner, and SHALL return the plaintext Setup Code once and store only its hash.

### Requirement 4: Confirm the admin email and finish setup

**User Story:** As the store owner, I want setup to finish only after I confirm my email, so that the admin account belongs to me.

#### Acceptance Criteria

1. WHEN Supabase Auth creates the admin account, THE Setup Wizard SHALL tell the admin to confirm the email address and SHALL NOT call the Complete Setup Function.
2. WHEN the Setup Wizard opens with a signed-in session and Setup Status is false, THE Setup Wizard SHALL call the Complete Setup Function.
3. IF the admin opens the confirmation link in a browser with no session, THEN THE Setup Wizard SHALL show a sign-in form for the admin email and password, and SHALL call the Complete Setup Function after a successful sign-in.
4. IF Supabase Auth reports that the admin email is already registered, THEN THE Setup Wizard SHALL show the sign-in form for that email and SHALL NOT create a second account.
5. WHEN the Complete Setup Function succeeds, THE App SHALL sign out the session.
6. WHEN the Complete Setup Function succeeds, THE Setup Wizard SHALL navigate to the Login Page.
7. IF the Complete Setup Function returns an error, THEN THE Setup Wizard SHALL show the error message and keep the entered values.
8. WHEN the Setup Wizard starts Supabase Auth sign-up, THE Setup Wizard SHALL set the confirmation redirect to the App base URL from environment configuration followed by `/setup`, so the link works on localhost and in production.

### Requirement 5: Complete setup in the database

**User Story:** As the store owner, I want setup to be all-or-nothing, so that a failed attempt never leaves a half-configured installation.

#### Acceptance Criteria

1. THE App Settings Table SHALL store Setup Status, the company name, the Setup Code hash, and the Pending Setup.
2. WHEN the Complete Setup Function runs, Setup Status is false, and the caller's session email matches the Pending Setup admin email, THE Complete Setup Function SHALL create the Public User Row for the caller, link it to the Admin Role, set Setup Status to true, clear the Pending Setup, and do so in one transaction.
3. IF Setup Status is true when the Complete Setup Function runs, THEN THE Complete Setup Function SHALL raise an error and change no data.
4. IF the caller has no session, or no Pending Setup matches the caller's session email, THEN THE Complete Setup Function SHALL raise an error and change no data.
5. WHEN two calls to the Complete Setup Function run at the same time, THE Complete Setup Function SHALL allow only one call to complete setup.

### Requirement 6: Restrict anonymous access

**User Story:** As the store owner, I want the public internet to learn nothing about my company before setup, so that my data stays private.

#### Acceptance Criteria

1. THE App Settings Table SHALL deny direct reads and writes from anonymous clients.
2. WHEN an anonymous client calls the Status Function, THE Status Function SHALL return only the Setup Status boolean.

### Requirement 7: Protect credentials

**User Story:** As the store owner, I want my admin password kept only by Supabase Auth, so that no application table can leak it.

#### Acceptance Criteria

1. THE App SHALL NOT write the admin password to any application table.
2. THE Setup Migration SHALL remove the password column from the `users` table if that column exists.

### Requirement 8: Preserve existing behavior

**User Story:** As an existing user, I want login and the dashboard to work as before once setup is done, so that the change does not disrupt daily use.

#### Acceptance Criteria

1. WHILE Setup Status is true, THE App SHALL keep the existing login and dashboard behavior unchanged.
