# Setup

Google and GitHub sometimes rename buttons, so a label may differ slightly.

## A. Put the files live on GitHub

1. Open the pull request and press **Merge pull request**, then **Confirm merge**.
2. In the repository, open **Settings > Pages**.
3. Under **Source**, choose **Deploy from a branch**. Choose branch **main** and folder **/ (root)**. Press **Save**.
4. Wait a minute or two, then open https://narvindprakash.github.io/trading-journal/?demo to try the page. Nothing is saved in the demo.

## B. Add the script to the Google Sheet

Use the same Google account that you will sign in with.

1. Open the Sheet **Trading_emotions_journal**.
2. Open **Extensions > Apps Script**. Delete any code that is there.
3. Open [apps-script/Code.gs](apps-script/Code.gs) here on GitHub, press the **Copy raw file** button, and paste it into Apps Script. Press **Save**.
4. In the bar at the top, choose **setup** and press **Run**.
5. Google asks for permission. Choose your account. If it says the app is not verified, press **Advanced**, then **Go to (project name)**. This appears because the script is your own. Press **Allow**.
6. Check the log at the bottom. It should say the tabs are ready and show your email as the only account that can sign in.
7. The Sheet now has three new tabs: TradeLog, DayLog and Rules.

## C. Publish the script

1. In Apps Script, press **Deploy > New deployment**.
2. Press the gear and choose **Web app**.
3. Set **Execute as** to **Me** and **Who has access** to **Anyone**. The script itself refuses everyone except you.
4. Press **Deploy** and copy the **Web app URL**. It ends with `/exec`.

## D. Create the Google sign-in ID

1. Open https://console.cloud.google.com with the same Google account.
2. At the top, open the project list and press **New project**. Name it `Trading journal` and create it. Make sure it is selected.
3. Search for **Google Auth Platform** and open it. Press **Get started**. Enter the app name `Trading journal` and your email, choose **External**, and finish.
4. Open **Audience** and add your own email under **Test users**.
5. Open **Clients** and press **Create client**. Choose **Web application**.
6. Under **Authorized JavaScript origins**, add exactly `https://narvindprakash.github.io` with no slash at the end. Leave the redirect section empty.
7. Press **Create** and copy the **Client ID**. It ends with `.apps.googleusercontent.com`. The client secret is not needed. Do not share it.

## E. Connect them

1. In Apps Script, open **Project Settings** (the gear), go to **Script properties**, and add a property named `CLIENT_ID`. Paste the Client ID as its value and save.
2. Put the Web app URL and the Client ID into `config.js` in this repository.
3. Open https://narvindprakash.github.io/trading-journal/ and sign in.

## F. Check it

1. Save one test trade on the laptop with the mic. Check that it appears in the TradeLog tab.
2. Save one on the phone.
3. Try a different Google account. It must be refused.
4. Delete the test rows from the Sheet.

## If you change the script later

Pasting new code is not enough. Open **Deploy > Manage deployments**, press the pencil, choose **New version**, and press **Deploy**. The link stays the same.
