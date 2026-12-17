# Edirom Mobile

Interface of [Edirom Online](https://github.com/Edirom/Edirom-Online) for smartphones and tablets. It reads the same editions as the desktop interface, but shows one view at a time in a layout made for touch screens. Devices can join a [Connected Workspace](https://github.com/Edirom/edirom-connected-workspace), also together with the desktop interface.

In a Connected Workspace session, the document on screen can be sent to another device with the share button in the view header (also offered where Mobile cannot show a view). It closes here once the other device has opened it, as "Back" would close it. Mobile shows one document at a time: a document it receives takes the place of the one on screen, and that one is sent back in exchange (see `documentTransfer.js`).

For what Edirom Mobile does for users and editors, see the [Edirom Mobile documentation](https://github.com/Edirom/Edirom-Online/blob/develop/docs/edirom-mobile.md) of Edirom Online. This README describes the part that is specific to this repository.

## Deployment

Edirom Mobile is not a standalone application. It is a submodule of [Edirom-Online-Frontend](https://github.com/Edirom/Edirom-Online-Frontend) (`mobile/`) and is copied into the Frontend's build, so it is served at `<frontend>/mobile/`:

- The Frontend redirects mobile devices to `mobile/index.html` (`resources/js/device-gateway.js`) and offers a "switch to mobile" button on the desktop UI. Mobile links back with a "Switch to desktop mode" entry in its menu.
- Backend and WebSocket URLs are read from the Frontend's `../config.json`. The labels come from the language files of [Edirom-Online-Backend](https://github.com/Edirom/Edirom-Online-Backend) (keys `mobile.*`).
- The Edirom web components are **not** part of this repository. `index.html` loads them from the Frontend's submodules in `../resources/js/` (`edirom-concordance-navigator`, `edirom-navigator`, `edirom-annotation-view`, `edirom-core-web-components` (`edirom-dom`), `edirom-image-viewer`, `edirom-controls`, `edirom-qr-code-scanner`, and `edirom-connected-workspace`, which is loaded on demand). They have to stay siblings in that directory, because they import each other (for example `../edirom-core-web-components/src/edirom-icon.js`).

## URL parameters

Edirom Mobile supports deep-linking through these URL parameters:

| Parameter | Description |
|---|---|
| `edition` | Edition ID |
| `work` | Work ID |
| `connection` | Concordance connection ID |
| `lang` | UI language, `de` or `en` |
| `uri` | A document to open, e.g. `xmldb:exist:///db/apps/ed1/sources/source1.xml#surface_12`. The same parameter as in Edirom-Online-Frontend's desktop UI. It needs `edition`. |
| `session` | ID of a Connected Workspace session to join, as in the invite links of the workspace. |

`ui=mobile` and `ui=desktop` are read by the Frontend (`device-gateway.js`) and decide which interface opens, whatever the device.

Example:

```text
http://localhost:8089/mobile/index.html?edition=edirom_edition_example&work=edirom_work_291f7ad8-9bb8-45eb-9186-801dec2f80d9&connection=test2
```


## Preferences

Edirom Mobile reads the edition's preferences (`prefs.xml`, see `resources/js/preferenceController.js`). Options of the `<web-components>` section are read with `getWebComponentOption` / `getWebComponentFlag`.

- `edirom_concordance_navigator` → `enable_qr_code_scanner`: the QR-code scanner of the Concordance Navigator is **off by default**. It is only enabled if the edition sets `value="true"`:

  ```xml
  <web-components>
      <web-component key="edirom_concordance_navigator">
          <option key="enable_qr_code_scanner" value="true"/>
      </web-component>
  </web-components>
  ```

  Boolean options are opt-in: anything but `true` (case-insensitive) counts as off.

- `edirom_concordance_navigator` → `qr_regex`: a regular expression that a scanned QR code has to match to be acted on. Without it every code is accepted. **Document URIs and links to Mobile itself are always accepted**, so the regex only has to describe what comes from outside, such as short links. An invalid regex logs a warning and disables the scanner. Write `&` as `&amp;` and `<` as `&lt;` in the XML.

  ```xml
  <option key="qr_regex" value="^https://qr\.example\.com/"/>
  ```

  Set it whenever the scanner is on.

### What a scanned QR code does

1. A **document URI** (`xmldb:exist://…`) opens in a view.
2. A link to **Mobile itself** is applied in the running app, without a reload: edition, work and connection change in place. This includes the invite QR code of a Connected Workspace session, which makes the scanning device join that session.
3. Any **other `http(s)` URL** may be a *short link* such as `https://qr.example.com/aGq`. Mobile requests it once with `Accept: application/json` and expects the answer `{"url": "<target>"}` (with CORS headers). The target is then handled like a scanned code. If there is no valid answer, the URL is opened in this tab as it is.

If `qr_regex` is set, only codes that match it are acted on, except for 1 and 2, which are always accepted.

## Development

Edirom Mobile runs inside the Frontend. To try a change, clone the Frontend with its submodules, work in its `mobile/` folder, build the Frontend as described in its [README](https://github.com/Edirom/Edirom-Online-Frontend#building-locally) and serve the build together with a backend:

```sh
git clone --recurse-submodules https://github.com/Edirom/Edirom-Online-Frontend.git
cd Edirom-Online-Frontend/mobile
```

A change here reaches Edirom Online once the submodule pointer of the Frontend has been updated.

## Contributing

Please report problems and wishes in the [issues of Edirom-Online](https://github.com/Edirom/Edirom-Online/issues) and see its [CONTRIBUTING](https://github.com/Edirom/Edirom-Online/blob/develop/CONTRIBUTING.md) file. For questions, see [Get in touch](https://github.com/Edirom/Edirom-Online#get-in-touch).

## License

Edirom Mobile is released to the public under the terms of the [MIT](LICENSE) open source license.
