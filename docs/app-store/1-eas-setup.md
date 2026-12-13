# Step 1: connect the app to your Expo account (EAS)

EAS is Expo's cloud service. It builds the real iPhone app for you (no Mac or
Xcode needed) and later sends it to TestFlight and the App Store.

This repository already has what EAS needs:

- `eas.json`: three kinds of build ("profiles"):
  - **development**: a test app with developer tools (needs `expo-dev-client`, added later).
  - **preview**: a normal app you can install on your own iPhone to try out.
  - **production**: the version that goes to TestFlight and the App Store. Its build
    number goes up by itself each time.
- `app.json`: `"owner": "teetraudsep"` (your Expo account) and the bundle identifier
  `com.teetraudsep.dinnerdecider` (the app's unique name in Apple's systems; it can't
  be changed after the first upload, so we keep this one).

You only need to do the steps below **once**. Nothing gets installed on your PC:
`npx` downloads EAS CLI for each run and then throws it away.

## 1. Get the latest code

Open **PowerShell**, then run these two commands:

```powershell
cd C:\Users\Kasutaja\OneDrive\Documents\DINNER_APP\dinner-decider
git pull
```

- `cd` moves into the app folder.
- `git pull` downloads the newest code (including `eas.json`).

## 2. Sign in to Expo

```powershell
npx eas-cli@latest login
```

This runs the EAS command-line tool and asks for your Expo **username**
(`teetraudsep`) and **password**. Type the password yourself; the letters don't
show while you type, that's normal. Press Enter.

If it asks `Need to install the following packages: eas-cli ... Ok to proceed?`,
type `y` and press Enter. That's only a temporary download, not an install.

Check it worked:

```powershell
npx eas-cli@latest whoami
```

It should print `teetraudsep`.

## 3. Create the project on Expo

```powershell
npx eas-cli@latest init
```

This creates a "dinner-decider" project on expo.dev and writes its ID into
`app.json` (a line like `"projectId": "1234abcd-..."`). Answer **Yes** if it asks to
create the project.

**Then send Claude the projectId** (copy the line from the PowerShell window, or
open `app.json` and copy it). Claude adds it to the code, so it's saved on GitHub.
After that, throw away your local change and pull, so you don't get a conflict:

```powershell
git checkout -- app.json
git pull
```

## 4. Tell EAS your Supabase address

Your `.env` file stays on your PC, so the cloud builder can't see it. Give EAS the
same two values (both are public by design, they're fine to share with Expo):

1. Go to https://expo.dev, sign in, open **dinner-decider** →
   **Environment variables** → **Add variables**.
2. Add `EXPO_PUBLIC_SUPABASE_URL` with the value from your `.env` file.
   Visibility: **Plain text**. Environments: tick **development**, **preview** and
   **production**. Save.
3. Do the same for `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

**Never** add the Anthropic API key or the Supabase secret key here. Those live only
in Supabase Edge Function secrets.

## What comes next (needs the Apple Developer account)

Once your Apple Developer account is active (99 USD a year), the first real
build is:

```powershell
npx eas-cli@latest build --platform ios --profile production
```

EAS will ask you to sign in to Apple and will create the certificates for you.
Claude will walk you through it then.
