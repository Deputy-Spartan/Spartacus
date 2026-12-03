# Spartacus iPhone app

A native iPhone shell that opens **spartc.us/app** (the phone version of the dashboard, in `apps/web/app/app`). Sign-in, screens and data all come from the website, so pushing the website updates the app. You only rebuild the app for a new icon, name or native feature.

The iPhone project (`ios/`) isn't kept in git. A cloud Mac makes it fresh on every build (`.github/workflows/ios-testflight.yml`), because building for iPhone needs a Mac and this project is developed on Windows.

## One-time setup

1. **Apple Developer account.** Join at developer.apple.com/programs ($99 a year). Approval takes 1 to 2 days.
2. **Team ID.** Go to developer.apple.com → Account → Membership details and copy your **Team ID** (10 characters).
3. **Make the app in App Store Connect.** Go to appstoreconnect.apple.com → Apps → **+** → New App.
   - Platform: iOS. Name: Spartacus.
   - Bundle ID: register **us.spartc.app** first under Certificates, IDs & Profiles → Identifiers if it isn't in the list.
   - SKU: spartacus.
4. **API key.** In App Store Connect → Users and Access → Integrations → App Store Connect API → Team Keys → **+**.
   - Name: GitHub. Access: **Admin** (needed so the build can make its own signing certificate).
   - Download the `.p8` file. You can only download it once.
   - Copy the **Key ID** and the **Issuer ID** shown on that page.
5. **Add 4 secrets in GitHub.** Go to Deputy-Spartan/Spartacus → Settings → Secrets and variables → Actions → New repository secret:
   - `APPLE_TEAM_ID`: the Team ID
   - `ASC_KEY_ID`: the Key ID
   - `ASC_ISSUER_ID`: the Issuer ID
   - `ASC_KEY_P8`: open the `.p8` file in Notepad and paste all of it, including the BEGIN and END lines
6. **Build.** Go to GitHub → Actions → **iPhone app to TestFlight** → Run workflow. It takes about 10 to 15 minutes.
7. **Install on your phone.** Get the **TestFlight** app from the App Store and sign in with your Apple ID. In App Store Connect → your app → TestFlight, add yourself as an internal tester. The build shows up after Apple finishes processing it (5 to 30 minutes).

## Later

- **Phone alerts** (push notifications) need an Apple push key and a small server change. That's the next step after the app runs.
- **App Store release:** fill in the store listing (screenshots, description, privacy) in App Store Connect and submit a TestFlight build for review.
