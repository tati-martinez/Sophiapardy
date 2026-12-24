# Quiz board: how to put it online

You need a web browser and the GitHub and Cloudflare accounts you already have. Nothing to install. Allow about 10 minutes.

## 1. Put the files on GitHub

1. Unzip `quiz-board.zip` on your computer.
2. On GitHub, create a new **private** repository called `quiz-board`.
3. Choose **uploading an existing file**.
4. Open the unzipped `quiz-board` folder, select everything **inside** it (`public`, `src`, `package.json`, `wrangler.jsonc`, `README.md`) and drag it all onto the page.
5. Choose **Commit changes**. The repository's front page should list those five items, not a single `quiz-board` folder.

## 2. Connect it to Cloudflare

1. In the Cloudflare dashboard, open **Workers & Pages**, then **Create**, then **Import a repository**.
2. If `quiz-board` isn't listed, choose the option to change Cloudflare's GitHub access, and add that repository.
3. Use these settings:

| Setting | Value |
|---|---|
| Project name | `quiz-board` (exactly this) |
| Build command | leave empty |
| Deploy command | `npx wrangler deploy` |

4. Choose **Deploy** and wait for it to finish. You get an address like `https://quiz-board.YOUR-NAME.workers.dev`.

## 3. Check it

1. Open your address with `/api/health` on the end. It should show `{"ok":true,"app":"quiz-board","v":1}`.
2. Open the address on your laptop and choose **Host a live game**.
3. On your phone, with Wi-Fi off, scan the QR code and join.
4. Start the game, pick a tile, wait 3.5 seconds for the buzzer to light up, and buzz on the phone.

Don't rely on it for a real session until step 4 works on two real devices.

## Running a game

- **Host page:** for you. It has all the controls. It doesn't show an answer until you choose **Show the answer**, so keep your own answer sheet if you want to check first.
- **Big screen:** open it from the host page and put it on the projector or share it in a call. It never shows an answer before you do.
- **Players:** each player or team joins on one device with the four-letter code or QR code. No accounts.
- **If someone's phone drops out:** they join again with the same name and keep their score.
- **Buzzers:** dark for the first 3.5 seconds of each clue, then they light up. You can change this before the game starts, or open them early.
- **Marking:** choose **Right** or **Wrong** after someone buzzes. You can show the answer first and mark them afterwards, but showing it ends the clue for everyone else.
- **Mistakes:** Undo goes back up to 12 steps. Select a score to correct it.
- **Sophia's Double:** one player wagers and answers alone.
- **Snow:** the Snow button turns it on or off on every screen in the game.
- A game is deleted 12 hours after the last action. Your boards stay in the browser you wrote them in. Use **Copy or paste** to move or back them up.

Anyone who has your address can open the page and host a game with their own board. They can't see your boards.
