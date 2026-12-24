# CleanFrame Lite

A quiet home screen for a rooted LG TV: one photo, a clock and your apps. You set it up by editing files in this repository. The TV has no server, settings page or background service.

It is a small rewrite of [CleanFrame for webOS](https://github.com/TheLord83/CleanFrame-webos).

## Change something

1. Open [`config.json`](config.json) on GitHub and click the pencil.
2. Edit it and commit to `main`.
3. The TV updates by itself, usually within a few minutes (GitHub caches files for up to 5). CleanFrame Lite has to be open on the screen.

If the file has a mistake, the TV says so and keeps the last working version. If it is offline, it uses its saved copy.

| Setting | What it does |
| --- | --- |
| `apps` | The apps in the dock, in order |
| `wallpaper` | A file in `wallpapers/`, an `https://` address, or a list of them |
| `wallpaperMinutes` | With a list: minutes per photo. `0` keeps the first one |
| `clock24h` | `true` for 21:30, `false` for 9:30 |
| `showLabels` | `false` hides the app names |
| `idleMinutes` | Minutes until the black screen with a moving clock, which protects the OLED panel. `0` turns it off |
| `weather` | `null`, or `{ "latitude": 40.7, "longitude": -74.0 }`. Add `"celsius": true` for Celsius |
| `buttons` | Any of `inputs` (HDMI picker), `apps`, `settings`, `screensaver`, `home` (LG's own home screen) |

This repository has to stay public for the TV to read it, so don't put anything private in it.

### Apps

Use the app's name as the TV shows it. **All apps** on the TV lists every name, with LG's own home screen as the first tile. `HDMI 1` to `HDMI 4` work too.

To change a label or icon, use the long form:

```json
"apps": [
  "Netflix",
  { "app": "HDMI 2", "name": "Xbox", "icon": "xbox" },
  { "app": "Peacock", "icon": "icons/peacock.png" }
]
```

An HDMI port with a tile in the dock shows the same name and icon under **Inputs**.

`icon` is a name from [`app/icons`](app/icons), a file you add to this repository, or an `https://` address. Without one, the app's own icon is used, and then its initials. If a name doesn't match, add the webOS app ID as `"id"`.

### Your own photo

Upload a 1920 × 1080 JPG to `wallpapers/` and put its path in `wallpaper`.

### Colors and layout

[`custom.css`](custom.css) is loaded live in the same way, so you can restyle anything without reinstalling.

## Install

In Homebrew Channel, open **Settings → Add repository** and enter:

```
https://raw.githubusercontent.com/deepkghosh05/CleanFrame-webos-improved/main/repo.json
```

Then install **CleanFrame Lite** from the app list.

## Open it with the Home button

Install [Home Chooser](https://github.com/webosbrew/home-chooser) from Homebrew Channel, open it, pick **CleanFrame Lite** and confirm. To go back, pick LG Home there.

## Update

Edits to `config.json` and `custom.css` need no update. When the app itself changes, open **CleanFrame Lite** in Homebrew Channel and select **Update**.

## Change the app itself

The code is in `app/`. After a change, run `python3 tools/build.py` and commit everything, or turn on GitHub Actions for this repository and it happens on every commit. Homebrew Channel then offers the update.
