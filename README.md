# LiaScript-Exporter

A generic LiaScript-Exporter that can export educational content into different
formats, so that LiaScript courses can also be utilized in different Learning
Management Systems (LMS) or as static documents (PDF, ePub, DOCX, ...).
Supported export formats include SCORM 1.2, SCORM 2004, IMS, xAPI, H5P, Web,
PDF, ePub, DOCX, Android, and more. See the last section
[LMS Support List](#LMS-Support-List)

**Try it now in your browser: <https://liascript.github.io/LiaScript-Exporter/>**
— no installation needed.

> __But__, it is still the easiest way to share your courses via
> __`https://LiaScript.github.io/course/?YOUR_REPO`__. The LiaScript course
> website is a fully fledged "offline-first" Progressive Web App (PWA), which
> allows to store all of your courses and states directly within your browser. If
> you are coming from Android, you can also directly install the website as an
> app on your device. Actually, there is no need for a back-end system anymore,
> but if you need to track the progress of your students, you can use this tool...

## Usage

The LiaScript-Exporter can be used in four ways:

### 1. Web App (recommended for most users)

Open **<https://liascript.github.io/LiaScript-Exporter/>** in your browser and
start exporting. There is nothing to install, and everything runs in your
browser: your course is never uploaded to a server.

- Upload your course as Markdown files or as a `.zip` of the whole folder, or
  import it from a public **GitHub or GitLab repository** (gitlab.com,
  self-hosted, or `gitlab://host/group/repo`)
- All presets (Moodle, ILIAS, OPAL, SCORM Cloud, ...) and advanced settings are
  available, just like in the desktop app
- Supported formats: SCORM 1.2, SCORM 2004, IMS, xAPI, H5P, Web, PDF, ePub,
  DOCX, JSON and RDF

A few things work differently from the desktop app:

- **Android** is not available in the browser. Use the
  [Docker image](#docker-android-export) instead.
- **PDF, ePub and DOCX** are created in the browser's memory, so very large
  courses can be slow or run out of memory. For those, use the desktop app.
- One export runs at a time, and only while its status page is open.
- Private repositories and other git hosts can't be imported; download the
  course and upload it as a `.zip` instead.
- GitLab files are loaded one by one, and GitLab limits anonymous requests per
  IP. Repositories with hundreds of files can hit that limit; use the desktop
  app or the CLI for those.

### 2. Desktop App

Download and install the desktop application for your operating system directly from the
[GitHub Releases](https://github.com/LiaScript/LiaScript-Exporter/releases)
page. It provides the same web UI without needing to install Node.js or run any
commands — just download, install, and open. Exports run in a separate process
rather than in a browser tab, so it is the better choice for very large courses.

<video src="https://github.com/user-attachments/assets/05ddc764-8522-437a-b569-00b4df7d98b6" controls width="600"></video>

### 3. Web UI (via CLI)

Install Node.js first (it includes `npm`):

<https://nodejs.org/en/download/>

Then install the LiaScript-Exporter globally:

``` bash
npm install -g @liascript/exporter
```

On Linux you may need `sudo`:

``` bash
sudo npm install -g @liascript/exporter
```

On Windows you may need to run the terminal with administrator privileges.

Then start the local web server:

``` bash
$ liaex serve
```

<video src="https://github.com/user-attachments/assets/f9d02a38-f6e0-45ef-b7a1-f9f424f8f318" controls width="600"></video>

This starts the LiaScript Export Server on port 3000 (default). You can specify a different port:

``` bash
$ liaex serve --port 8080
```

The server only accepts connections from your own machine. To reach it from
other devices, set `LIAEX_HOST=0.0.0.0` (the Docker image does). The API has
no login, so only do that in a network you trust. Browser apps on another
origin may call the API only when it is listed in `LIAEX_CORS_ORIGIN`
(comma separated, or `*`).

The web interface allows you to:

- **Upload files** or specify a **Git repository** as your project source
- Select an **export target** (Moodle, ILIAS, OPAL, Generic LMS, Web, PDF, ePub, DOCX, xAPI, H5P)
- Configure **advanced settings** for your export
- Queue export jobs and track their status

All exports are processed asynchronously in a queue, with only one export running at a time. After submitting an export, you'll receive a job ID and can track the progress on a status page.

### 4. CLI

For scripting, automation, or CI/CD pipelines, the exporter can be used directly from the command line. Install the same way as above (Node.js + `npm install -g @liascript/exporter`).

Once installed, use `liaex` or `liascript-exporter`. Core options:

``` shell
-h --help     show help
-i --input    input file (Markdown or YAML for projects)
-p --path     path to pack (defaults to the input file's directory)
-o --output   output file name (default: "output"; extension set by format)
-f --format   scorm1.2, scorm2004, ims, web, pdf, epub, docx, xapi, h5p,
              android, desktop, project, rdf, json, fullJson (default: json)
-s --style    additional CSS for the iframe that wraps the course
              (--scorm-iframe, --web-iframe, IMS)
-v --version  print version
-k --key      ResponsiveVoice key for text-to-speech

   --git-url     clone a git/GitHub/GitLab repository (also gitlab://host/...) and export from it (used instead of -i)
   --git-branch  branch or tag to checkout (default: repository default)
   --git-subdir  subdirectory within the repository to use as the root
   --git-file    specific markdown file to export (default: README.md or first .md found)
```

Format-specific options are documented in the sections below. You can also run
`liaex --help` at any time to see the full list.

### Export from a Git repository

Instead of pointing `-i` at a local file, you can let the exporter clone a
repository and export directly from it with `--git-url`. The repo is cloned to a
temporary directory and removed automatically when the export finishes.

``` bash
# Export the README.md of a repository to SCORM 2004
liaex --git-url https://github.com/LiaScript/LiaScript -f scorm2004 -o course

# Export a specific file from a branch/subdirectory
liaex --git-url https://github.com/user/repo \
  --git-branch main \
  --git-subdir docs \
  --git-file 01_Intro.md \
  -f web -o course
```

GitLab links work as well, on gitlab.com and on self-hosted instances. As in
LiaScript, a self-hosted GitLab can be marked with `gitlab://` instead of
`https://`. Branch, subdirectory and file are taken from a `-/blob/`, `-/raw/`
or `-/tree/` link; `--git-branch`, `--git-subdir` and `--git-file` override them.

``` bash
liaex --git-url https://gitlab.com/group/repo/-/blob/main/course/README.md -f h5p -o course
liaex --git-url gitlab://git.example.org/group/repo -f scorm1.2 -o course
```

### Presets

Presets bundle a format together with the recommended options for a specific
learning platform, so you don't have to remember the right `--scorm-*` flags for
each LMS. Use them with `-f presets` followed by the preset flag:

``` bash
liaex -f presets --scormcloud-2004 -i course/README.md -o course
```

| Preset flag         | Platform     | Format    |
| ------------------- | ------------ | --------- |
| `--moodle3`         | Moodle 3.x   | scorm1.2  |
| `--moodle4`         | Moodle 4.x   | scorm1.2  |
| `--moodle5`         | Moodle 5.x   | scorm1.2  |
| `--ilias`           | ILIAS        | scorm1.2  |
| `--opal`            | OPAL         | scorm1.2  |
| `--scormcloud-1.2`  | SCORM Cloud  | scorm1.2  |
| `--scormcloud-2004` | SCORM Cloud  | scorm2004 |
| `--openolat`        | OpenOlat     | scorm1.2  |
| `--openedx`         | Open edX     | scorm2004 |
| `--learnworlds`     | LearnWorlds  | scorm2004 |

Run `liaex -f presets` to list the available presets, or
`liaex -f presets --<preset>` (without an input) to print a preset's full
configuration. Any extra options you pass on the command line override the
preset's defaults.

<video src="https://github.com/user-attachments/assets/591a6c89-f91e-401f-8b6d-8523f7173d78" controls width="600"></video>

### Docker (Android export)

Android exports require the Android SDK, which can be complex to set up locally.
The easiest approach is to use the pre-built Docker image:

``` bash
docker pull liascript/exporter
```

Then run an Android export inside the container:

``` bash
docker run --rm -v $(pwd):/work liascript/exporter \
  liaex -f android \
  -i /work/README.md \
  --android-appId io.github.liascript.mycourse \
  --output /work/output
```

Alternatively you can build the image yourself from the provided `Dockerfile` in
this repository:

``` bash
docker build -t liascript/exporter .
```

<video src="https://github.com/user-attachments/assets/f6cdc80d-1765-41bb-8f09-fa0a8fd26047" controls width="600"></video>

You can also use the Docker container to run the web UI:

``` bash
docker run --rm -p 4000:4000 liascript/exporter
```

Then open <http://localhost:4000> in your browser to access the export UI.

<video src="https://github.com/user-attachments/assets/10018dad-05b1-46f8-bfda-e5ffa9e81086" controls width="600"></video>

## Format Reference

### SCORM1.2

If you want to generate a SCORM1.2 conformant package of your LiaScript-course,
use the following command:

``` shell
$ liaex -i project/README.md --format scorm1.2 --output rockOn

..
project/README.md
project/Lizenz.md
..
[17:8:33] SCORM 'Init'
...
[17:8:33] SCORM 'Archiving /tmp/lia202037-30349-o6yx80.zb0eo/pro to rockOn.zip'
[17:8:34] SCORM 'rockOn.zip 4977779 total bytes'
Done

$ ls
.. rockOn.zip ..
```

The format is `scorm1.2` and the input folder is `project/README.md`. All the
content and sub-folders of this folder is then copied into your SCORM.zip. The
name is defined by your output definition and contains the current version
number of you course as well as the current date.

> Note: With the default connector, SCORM 1.2 stores only the location, all
> states of quizzes, surveys, etc. are lost after a reload. Use
> [`--scorm-storage suspend`](#scorm-learner-data---scorm-storage) to keep
> them, or __SCORM2004__ as output.

__Text 2 Speech `--key`__

If you want to use text2speech, you will have to register your website (where
the scorm package will be served) at <https://responsivevoice.org/> ... it is free
for educational and non commercial purposes. After your registration, you will
get a key in the format of `KluQksUs`. To inject this key into your package,
simply add the key as a parameter:

``` shell
$ liaex -i project/README.md --format scorm1.2 --key KluQksUs --output rockOn
...
```

__Mastery Score `--scorm-masteryScore`__

You can define the percentage of quizzes and surveys a student had to fullfil
in order to accomplish or pass the course by adding the `--scorm-masteryScore`
parameter. Just set it to 0 to allow all to pass the course, otherwise choose a
value between 0 and 100. All quizzes and surveys are treated equally, thus if
your course contains 10 quizzes, every quiz counts as 10%. If you do not set
this parameter, a default value of 0 is used, so every learner passes.

``` shell
$ liaex -i project/README.md --format scorm1.2 --scorm-masteryScore 0 --output rockOn
...
```

__Other Root `--path`__

If your README is not in the root of your project, you can also use the `--path`
parameter to the directory to be copied into your scorm project. You will still
have to use `--input` to define the main course document, but his has to be
relative to path parameter.

__`--scorm-organization`__

This parameter simply sets the organization parameter in your SCORM
`imsmanifest` file. All other parameters are taken from the course.

__`--scorm-typicalDuration`__

Set the expected duration of the course in ISO 8601 duration format (e.g. `PT1H30M0S` for 1.5 hours). Default is `PT0H5M0S`.

__`--scorm-iframe`__

Some LMS like ILIAS or OpenOlat seem to have problems with the required
`startingParameter` and will not load SCORM1.2 courses properly. To fix this,
this parameter can be used. It tries to run the course within an additional
`<iframe>`.

__`--scorm-embed`__

Embed the Markdown source directly into the JavaScript code. Use this for Moodle 4 and other LMS that impose restrictions on dynamic loading of external resources.

__`--lia-subfolder`__

Place course files (Markdown, images, audio, etc.) into a `content/` subfolder, keeping LiaScript app files at the root. Automatically implies `--scorm-embed` for LMS compatibility.

### SCORM2004

This output format provides the same settings as `scorm1.2`, but it allows to
store state information within the backend LMS. Currently supported are the
states for:

* quizzes
* surveys
* tasks

coding elements currently exceed the max storage capacity, that is why these
are not stored at the moment.

``` shell
$ liaex -i project/README.md --format scorm2004 --output rockOn
..
project/README.md
project/Lizenz.md
..
[12:38:31] SCORM 'Init'
...
[12:38:31] SCORM 'Archiving /tmp/lia2022114-556265-d2jh0k.odg7e/pro to rockOn.zip'
[12:38:32] SCORM 'rockOn.zip 19588706 total bytes'
Done

$ ls
.. rockOn.zip ..
```

### SCORM learner data `--scorm-storage`

By default, the LiaScript runtime in a SCORM package keeps the course settings
in `cmi.suspend_data` and, in SCORM 2004, the quiz states as JSON in the
interactions. With `--scorm-storage suspend` (for `scorm1.2` and `scorm2004`)
the package uses a different connector instead:

* **Everything is restored.** Quizzes, surveys, task lists, the code of
  executable code blocks (the current version of each project), the settings
  and the last slide are kept, compressed, in `cmi.suspend_data`. This also
  works in SCORM 1.2.
* **Teachers can read the answers.** Every quiz, survey, task list and code
  project is reported as one interaction, named after its question, e.g.
  `Q14.1_What_is_the_capital_of_France`, with the learner's answer, the correct
  answer and the result:
  * SCORM 1.2 reports readable text: `Python; HTML`,
    `Germany: Berlin; France: Paris`, `[x] Task A; [ ] Task B`.
  * SCORM 2004 uses the matching interaction types (`choice`, `matching`,
    `fill-in`, `long-fill-in`, `other`). Options are reported as ids that the
    interaction's description explains, e.g.
    `Which are programming languages? [o1=Python, o2=JavaScript, o3=HTML]`.
  * A quiz counts as `correct` only if the learner solved it; a revealed
    solution counts as wrong. Surveys, tasks and code are `neutral`.
* **Values every LMS accepts.** Line breaks are shown as `⏎`, `"` as `＂`, and
  long answers and code are shortened with `…[+N]` to the limits of the data
  model.
* **Status and score** use the fields SCORM defines for them: `incomplete`
  from the start, `completed` once all quizzes and surveys are done, and
  `passed`/`failed` only if a mastery score is set. Neither status is ever set
  back. The score is reported in percent (1.2) or as points and scaled
  (2004).
* In SCORM 1.2, `passed`, `failed` and `completed` end the attempt (Moodle,
  for example, then opens it for review only), and with a mastery score
  Moodle turns any reported score into `passed`/`failed` when the learner
  leaves. So with a mastery score, a SCORM 1.2 package reports its score and
  result once all quizzes and surveys are done; until then the attempt stays
  `incomplete` and the learner can come back. SCORM 2004 reports the score
  along the way.
* Without credit (`no-credit` or `browse` mode, e.g. ILIAS without learning
  progress) the state is still kept, but nothing is reported.

> Moodle shows SCORM 1.2 answers in the activity's *Interactions report*
> (tick *Summary of question*, *right answer* and *result*), downloadable as
> a table for all learners. SCORM 2004 answers only appear under *Track
> details* of each attempt; the interactions report stays empty for them.

``` shell
$ liaex -i project/README.md --format scorm1.2 --scorm-storage suspend --scorm-masteryScore 80 --output rockOn
```

Where to find the answers:

| LMS       | SCORM 1.2                                                    | SCORM 2004                                    |
| --------- | ------------------------------------------------------------ | --------------------------------------------- |
| Moodle    | Reports → Interactions report (four columns per question), download for all learners | Reports → Attempt → Track details, per learner |
| ILIAS     | Learning progress / SCORM tracking data, export of interactions | the same                                    |

Limits:

* `cmi.suspend_data` holds 4096 characters in SCORM 1.2 (64000 in 2004). If
  the state does not fit, code is left out first, then tasks, surveys, and
  only at last quizzes; the browser console names what was not saved.
* SCORM 1.2 reports at most 255 characters per answer, SCORM 2004 at most
  3990 characters of code.
* Code that is edited but never run is not stored.
* Up to 250 elements per course are reported.
* If the course is changed after learners started, answers to changed
  elements start afresh; the others are kept.

### SCORM Examples

Minimal examples for SCORM1.2 and SCORM2004 for tested LMS:

| LMS                                                   | Command                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [ILIAS](https://www.ilias.de)                         | `liaex -i course/README.md -f scorm2004 --scorm-masteryScore 80 --scorm-iframe`             |
| [learnworlds.com](https://learnworlds.com)            | `liaex -i course/README.md -f scorm2004 --scorm-masteryScore 80 --scorm-iframe`             |
| Moodle 3.x                                            | `liaex -i course/README.md -f scorm1.2 --scorm-masteryScore 80 --scorm-iframe`              |
|                                                       | [YouTube demonstration](https://www.youtube.com/watch?v=yk4uEqoKcpw)                        |
| Moodle 4.x                                            | `liaex -i course/README.md -f scorm1.2 --scorm-masteryScore 80 --scorm-embed`               |
| [OPAL](https://www.bps-system.de/opal-lernplattform/) | `liaex -i course/README.md -f scorm1.2 --scorm-masteryScore 80 --scorm-embed`               |
| [open edX](https://openedx.org)                       | `liaex -i course/README.md -f scorm1.2 --scorm-masteryScore 80 --scorm-embed`               |
| [OpenOlat](https://www.openolat.com)                  | `liaex -i course/README.md -f scorm1.2 --scorm-masteryScore 80 --scorm-embed`               |
| [scorm.cloud](https://app.cloud.scorm.com)             | `liaex -i course/README.md -f scorm2004 --scorm-masteryScore 80 --scorm-iframe`             |
|                                                       | Additionally check: Course Properties >> Compatibility Settings >> Wrap SCO Window with API |



### IMS Content

IMS Content is a very simplistic packaging format. Which allows you to embed
your course different LMS. The standard for the packaging format is defined
[here](https://www.imsglobal.org/content/packaging/index.html).

We currently support the latest v1.1.4 standard.

``` shell
$ liaex -i project/README.md --format ims --output course
..
project/README.md
project/Lizenz.md
..
6041733 total bytes
archiver has been finalized and the output file descriptor has closed.

$ ls
.. course.zip ..
```

__`--ims-indexeddb`:__ By default no states are preserved, which means, if you
reload the course, all quiz and coding states are destroyed. By using this
option a course is generated, which stores the content within the browsers local
`indexeddb`.

__`--lia-subfolder`:__ Place course files (Markdown, images, audio, etc.) into a `content/` subfolder, keeping LiaScript app files at the root.

``` shell
$ liaex -i project/README.md --format ims --output course --ims-indexeddb
..
project/README.md
project/Lizenz.md
..
6041733 total bytes
archiver has been finalized and the output file descriptor has closed.

$ ls
.. course.zip ..
```

### WEB

This format will generate an autonomous & standalone web-project that can be uploaded
to any webserver.

```
$ liaex --format web -i project/README.md -o outputFolder
updating title ...
updating description ...
updating logo ...
```

All required sources as well as your project are copied into the `outputFolder` and
your course-file will be used as the default course. If you have defined the macros
`comment` and `logo` within your course, these information will also be injected into
the index.html. Such that, if you share your project via facebook or twitter, this
information is used to generate preview cards properly.

If you want your site to speak the text out loud, then you will have to add your
responsivevoice-key via `--key`.

__`--web-zip`:__ Use this parameter to directly bundle all input into a zip
file instead of a folder.

__`--web-iframe`:__ This will put the course into an secondary iframe, which will
hide the course-URL (the Markdown-file). Unfortunately, it will not be possible
anymore to link from outside to a specific slide.

__`--web-indexeddb`:__ Generate a LiaScript package that will store states persistently.
By default, the database is generated uniquely for the packed course. That means,
every update will use a new database, which makes sense, if and only if, typos get
corrected or content is added to the end of the document. Mixing content and moving
quizzes and surveys to different slides might cause some problems in restoring the
state. But you can use this parameter with a key:

```shell
liaex --format web -i project/README.md -o outputFolder --web-indexeddb someKeyToUse
updating title ...
updating description ...
updating logo ...
```

> **Note:** Web exports must be served over HTTP — opening `index.html` directly
> in a browser (`file://`) will not work due to browser security restrictions.
> To preview locally, use any static file server, for example:
>
> ```shell
> # using Node.js serve
> npx serve outputFolder
>
> # using Python
> python3 -m http.server --directory outputFolder
> ```
>
> Then open `http://localhost:3000` (or the port shown) in your browser.

### Android

> **Tip:** Setting up the Android SDK locally can be complex. The easiest approach
> is to use the pre-built Docker image — see [Docker (Android export)](#Docker-Android-export) above.

To generate an APK project of your course locally, download the
[Android SDK](https://developer.android.com/studio) and provide the path
via the option `--android-sdk`. Additionally you will have to define an `appId`
via `--android-appId`, which is in most cases a unique URL (in reverse order)
that is pointing to your website/project. This export uses
[capacitorjs](https://capacitorjs.com) to pack the entire LiaScript runtime
environment and your resources into one installable Android apk.

``` shell
$ liaex -f android \
  -i ../LiaBooks/Arbeitsbuch-Prolog/README.md \
  --android-sdk /home/andre/Android/Sdk \
  --android-appId io.github.liascript.arbeitsbuch-prolog
...
../LiaBooks/Arbeitsbuch-Prolog
../LiaBooks/Arbeitsbuch-Prolog/img
../LiaBooks/Arbeitsbuch-Prolog/img/turtle.png
...
added 401 packages, and audited 402 packages in 34s

23 packages are looking for funding
  run `npm fund` for details

5 moderate severity vulnerabilities

...
✔ Adding native android project in android in 37.13ms
✔ add in 38.39ms
✔ Copying web assets from dist to android/app/src/main/assets/public in 97.33ms
✔ Creating capacitor.config.json in android/app/src/main/assets in 207.60μs
✔ copy android in 100.41ms
✔ Updating Android plugins in 592.70μs
[info] Found 1 Capacitor plugin for android:
       @capacitor-community/text-to-speech@1.1.2
✔ update android in 18.04ms
✔ Syncing Gradle in 143.57μs
[success] android platform added!
Follow the Developer Workflow guide to get building:
https://capacitorjs.com/docs/basics/workflow
📦  Capacitor Resources v2.0.5
-----------------------------

Checking files and directories...
 ✓  Processing files for: android
 ✓  Icon file ok (1024x1024)
 ✓  Splash file ok (2732x2732)
 ✓  Output directory ok (resources)

Generating files...
 ✓  Generated icon files for android
 ✓  Generated splash files for android
 ✓  Successfully generated all files
Root path: /tmp/lia202227-209284-1q2g2zd.tn3x

----------------------------------------------

📦  Capacitor resources generated successfully!
...
Currently detected usages in: root project 'android', project ':app', project ':capacitor-android', ...
> Task :app:preBuild UP-TO-DATE
> Task :app:preDebugBuild UP-TO-DATE
> Task :capacitor-android:preBuild UP-TO-DATE
> Task :capacitor-android:preDebugBuild UP-TO-DATE
> Task :capacitor-android:compileDebugAidl NO-SOURCE

Deprecated Gradle features were used in this build, making it incompatible with Gradle 8.0.
Use '--warning-mode all' to show the individual deprecation warnings.
See https://docs.gradle.org/7.0/userguide/command_line_interface.html#sec:command_line_warnings

BUILD SUCCESSFUL in 3s
103 actionable tasks: 103 executed

DONE

$ ls 
... output.apk ...
```

> __Note:__ To achieve better performance and offline capabilities, try to add
> all resources as local ones to your project (i.e. images, audio,scripts, css).
>
> If you want to preview the result, simply use `--android-preview`, which will
> open android-studio

__`--android-appName`__

Name of the app. The main title of the course is used as default.

__`--android-icon`__

Optional app icon image (1024x1024 px).

__`--android-iconBackgroundColor`__ / __`--android-iconBackgroundColorDark`__

Background color of the adaptive app icon in light and dark mode (defaults:
`#bbbbbb` and `#555555`).

__`--android-release`__ / __`--android-bundle`__

Build a signed release APK, or a signed AAB for the Play Store, instead of a
debug APK. Signing uses `--android-keystore`, `--android-keystorePassword`,
`--android-keyAlias` and `--android-keyPassword` (or the environment variables
`KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` and `KEY_PASSWORD`).

__Still a bit experimental__

### Desktop

Wraps the offline web export (`--web-indexeddb`) into a
[Neutralinojs](https://neutralino.js.org/) app for macOS, Windows and Linux. It
uses the system webview (WKWebView, WebView2, WebKitGTK) instead of bundling a
browser, so an app is about 3 MB plus the course. Everything builds on any
system within seconds and offline, no Xcode or Wine needed, also in the web
app, which builds one platform per export.

``` shell
$ liaex -i README.md -f desktop \
  --desktop-appId io.github.liascript.mycourse \
  -o mycourse
...
✅ mycourse-win-x64.exe
✅ mycourse-linux-x64.zip
✅ mycourse-mac-universal.zip
```

The Windows `.exe` carries the course inside. The mac zip holds one `.app`
for Intel and Apple Silicon, the Linux zip a folder with the executable and its
`resources.neu`. The Neutralinojs binaries ship in `dist/assets/desktop-*`
(`npm run asset:desktop` updates them).

__`--desktop-appId`__ (required) unique id in reverse URL notation.

__`--desktop-appName`__ name of the app, defaults to the course title.

__`--desktop-icon`__ png with 1024x1024 px, defaults to the LiaScript logo.

__`--desktop-platform`__ comma separated subset of `mac,win,linux` (default: all).

> Unsigned apps trigger warnings: on macOS right-click → "Open" (or
> `xattr -cr MyCourse.app`), on Windows SmartScreen → "More info" → "Run
> anyway". Rendering and read-aloud depend on the system's webview; Linux needs
> `libwebkit2gtk-4.1`. The course runs on a local server at a port derived from
> the appId, which keeps the stored progress across starts.

### PDF

For printing out courses to PDF this package uses
[puppeteer](https://github.com/puppeteer/puppeteer/blob/main/docs/api/puppeteer.pdfoptions.md),
which is an entire browser. This blows up the project a bit, but it allows to
store also the results of iframes, and to run coding examples. What this export
does is basically load the entire course within a single page and run all
scripts included, code examples, etc. Videos, iframes, audio, etc. are preserved
as screenshots, which provide a link to the original resource.

This format has a `--pdf-preview` mode, which allows you to inspect your course,
which works also with https inputs.

``` shell
liaex --format pdf --pdf-preview -i https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/00_Einfuehrung.md
```

There are a couple of tweaks, that you can use, have a look at the following
resource:

[Puppeteer pdf settings](https://github.com/puppeteer/puppeteer/blob/main/docs/api/puppeteer.pdfoptions.md)

__`--pdf-stylesheet`__

Next to these settings, you can also change the appearance of fonts, colors, etc.
with you custom CSS. This can define anything, and you can also overwrite all CSS
variables LiaScript is based on.

``` bash
$ cat custom.css \
:root {
    --color-highlight: 2, 255, 0;
    --color-background: 122, 122, 122;
    --color-border: 0, 0, 0;
    --color-highlight-dark: 0, 0, 0;
    --color-highlight-menu: 0, 0, 0;
    --color-text: 0, 0, 255;
    --global-font-size: 1rem;
    --font-size-multiplier: 2;
}% 
$
$ liaex --format pdf \
  -o example \
  --pdf-stylesheet custom.css \
  -i https://github.com/TUBAF-IfI-LiaScript/VL_ProzeduraleProgrammierung/blob/master/08_Objekte.md

depending on the size of the course, this can take a while, please be patient...
```

__`--pdf-theme`__

If you want to change only the appearance by defining the LiaScript theme,
which can be either: default, turquoise, blue, red, yellow.

``` bash
$ liaex --format pdf \
  -o example \
  --pdf-theme red \
  -i https://github.com/TUBAF-IfI-LiaScript/VL_ProzeduraleProgrammierung/blob/master/08_Objekte.md

depending on the size of the course, this can take a while, please be patient...
```

__`--pdf-timeout`__

You have to be aware, that the PDF generation can be quite time consuming
especially for large courses with a lot of scripts and code-snippets to be
executed and multimedia to be loaded. `puppeteer` thus sometimes does not know
when the course is ready. If the generation fails, you can add an extra wait
time in milliseconds with this option; by default there is none.

``` bash
$ liaex --format pdf \
  -o example \
  --pdf-timeout 15000 \
  -i https://github.com/TUBAF-IfI-LiaScript/VL_ProzeduraleProgrammierung/blob/master/08_Objekte.md

depending on the size of the course, this can take a while, please be patient...
```

__`--pdf-form`__

Turns the quizzes into a fillable PDF form. LiaScript's own __Check__ and
solution buttons keep working in readers that run PDF JavaScript, such as Adobe
Acrobat/Reader or Firefox: a check compares with the course's solution and
shows LiaScript's feedback in the course language. As in LiaScript, a quiz that
is solved or resolved is closed: its fields become read only. Surveys get their
__Submit__ button, which closes the survey once every question (or every row of
a matrix) is answered. Readers without JavaScript (macOS Preview, most mobile
apps) still let learners fill in the form; tasks become fillable fields too.

``` bash
$ liaex --format pdf --pdf-form -i README.md
```

The web app, which prints through the browser's print dialog, needs two steps:
save the print as PDF, then choose that file on the export's status page, which
turns it into the form. This needs a PDF saved by Chrome or Edge, which keep the
links the form is built from.

The solution button is there when the course shows it from the start (the
default); one that appears only after some trials (`data-solution-button="3"`)
or never is left out. Hints, custom feedback texts (`data-text-solved`, …) and
quizzes checked by a script (`[[!]]`) are not part of the form. Form fields are
written in Helvetica, which covers Latin-1 only: a selection quiz whose options
it cannot write keeps its printed look.

The following are puppeteer-specific settings (see [puppeteer PDF options](https://github.com/puppeteer/puppeteer/blob/main/docs/api.md#pagepdfoptions)):

__`--pdf-scale`__ Scale of the webpage rendering. Defaults to 1. Must be between 0.1 and 2.

__`--pdf-displayHeaderFooter`__ Display header and footer. Defaults to false.

__`--pdf-headerTemplate`__ HTML template for the print header. You can use the classes `date`, `title`, `url`, `pageNumber`, `totalPages`.

__`--pdf-footerTemplate`__ HTML template for the print footer. Same format as `--pdf-headerTemplate`.

__`--pdf-printBackground`__ Print background graphics. Defaults to true; turn it off with `--pdf-printBackground false`.

__`--pdf-landscape`__ Paper orientation. Defaults to false.

__`--pdf-pageRanges`__ Paper ranges to print, e.g. `"1-5, 8, 11-13"`.

__`--pdf-format`__ Paper format (e.g. `A4`, `Letter`). Takes priority over width/height. Defaults to A4.

__`--pdf-width`__ Paper width, accepts values with units (e.g. `210mm`).

__`--pdf-height`__ Paper height, accepts values with units.

__`--pdf-margin-top`__ Top margin, accepts values with units.

__`--pdf-margin-right`__ Right margin, accepts values with units.

__`--pdf-margin-bottom`__ Bottom margin, accepts values with units.

__`--pdf-margin-left`__ Left margin, accepts values with units.

__`--pdf-preferCSSPageSize`__ Give any CSS `@page` size declared in the page priority over `--pdf-format` / width / height options.

__`--pdf-omitBackground`__ Hide the default white background, allowing screenshots with transparency. Defaults to false.

### ePub

ePub export generates e-books from your LiaScript course using Puppeteer to render content and the `@lesjoursfr/html-to-epub` library to produce the ePub file. The output is compatible with most e-readers.

``` shell
$ liaex -i project/README.md --format epub --epub-title "My Course" --epub-author "Author Name" --output course
```

**Settings** (title, author, language, description and cover default to the
course's own header):

`--epub-title` Title of the book.

`--epub-author` Author name(s), semicolon-separated for multiple authors.

`--epub-publisher` Publisher name.

`--epub-cover` Path to cover image (absolute path or URL).

`--epub-description` Book description.

`--epub-language` Language code in 2 letters (default: `en`).

`--epub-version` EPUB version: 2 or 3 (default: 3).

`--epub-stylesheet` Path to custom CSS file for styling.

`--epub-theme` LiaScript theme: default, turquoise, blue, red, yellow.

`--epub-toc-title` Title for table of contents (default: `"Table Of Contents"`).

`--epub-hide-toc` Hide table of contents in the generated EPUB (default: false).

`--epub-timeout` Additional wait time for rendering in ms (default: none).

`--epub-form` Turns the quizzes and surveys into a form, for readers that run
JavaScript (Apple Books, Thorium, …): the same check, solution and submit
buttons, trial count and feedback as `--pdf-form`, in LiaScript's texts. Other
readers, Kindle among them, show the worksheet as without the option: boxes,
circles and lines. Chapters with quizzes then carry a script, declared as
`scripted`; some stores do not accept that, so it is an option.

`--epub-fonts` Comma-separated paths to custom font files to embed.

`--epub-chapter-title` Custom title for the main chapter (default: course title).

`--epub-preview` Open preview browser for debugging (default: false).

### DOCX

DOCX export generates Microsoft Word documents from your LiaScript course using Puppeteer to render content and the `@turbodocx/html-to-docx` library. The output is compatible with Microsoft Word 2007+, LibreOffice Writer, and Google Docs.

``` shell
$ liaex -i project/README.md --format docx --output course
```

**Optional settings:**

`--docx-title` Title of the document.

`--docx-author` Author / creator of the document.

`--docx-subject` Subject of the document.

`--docx-description` Description of the document.

`--docx-language` Language code for spell checker (default: `en-US`).

`--docx-orientation` Page orientation: portrait or landscape (default: `portrait`).

`--docx-font` Font name (default: `Arial`).

`--docx-font-size` Font size in half-points/HIP (default: 22, equals 11pt).

`--docx-header` Enable header in the document (default: false).

`--docx-header-html` Custom HTML string for the header.

`--docx-footer` Enable footer in the document (default: false).

`--docx-footer-html` Custom HTML string for the footer.

`--docx-page-number` Add page numbers to the footer (default: false).

`--docx-stylesheet` Path to a local CSS file to inject before export.

`--docx-theme` LiaScript theme: default, turquoise, blue, red, yellow.

`--docx-timeout` Additional wait time after rendering in ms (default: none).

`--docx-preview` Open preview browser for debugging (default: false).

### xAPI

xAPI (Experience API / Tin Can API) is a standard for tracking learning experiences and interactions with a Learning Record Store (LRS). The exporter generates a self-contained web package with a `tincan.xml` manifest.

``` shell
$ liaex -i project/README.md --format xapi --output course
```

`--xapi-endpoint` URL of the Learning Record Store (LRS) endpoint.

`--xapi-auth` Authentication string for the LRS (e.g., `"Basic dXNlcm5hbWU6cGFzc3dvcmQ="`).

`--xapi-actor` JSON string representing the xAPI actor (default: anonymous).

`--xapi-course-id` Custom identifier for the course (default: a generated `https://liascript.github.io/course/…` ID, the same in `tincan.xml` and in the package, so statements of a standalone and of an LMS-launched package share one activity).

`--xapi-course-title` Custom title for the course (default: from document).

`--xapi-mastery-threshold` Score threshold for mastery (default: 0.8).

`--xapi-progress-threshold` Score threshold for progress (default: 0.9).

`--xapi-debug` Enable debug logging for xAPI statements.

`--xapi-zip` Package the output as a zip file.

`--lia-subfolder` Place course files (Markdown, images, audio, etc.) into a `content/` subfolder, keeping LiaScript app files at the root.

#### What is stored in the LRS

The package sends one statement per event and restores the learner's state
from them on the next visit (per learner and registration):

* `experienced` for every slide, named `3. Lists and Tasks`; the course
  resumes at the last one.
* `answered` when a quiz is checked or resolved, or a survey is submitted
  (only that survey, and only once).
* `interacted` when a task list changes, and when the learner runs code they
  changed: the code is stored and comes back on the next visit (code that is
  edited but never run is not stored).
* `initialized`, `progressed`, `completed` and `suspended`/`terminated` for
  the course, with progress, score and time.

#### How answers appear

Every quiz, survey, task list and code project is an xAPI
`cmi.interaction` activity, so statement browsers, CSV exports and analytics
tools can show it directly:

* **Name:** the question, e.g. `Which are programming languages?` (or the
  slide title if there is no text in front of the element).
* **Definition:** the interaction type (`choice`, `matching`, `fill-in`,
  `long-fill-in`, `other`), the options (`choices`, or `source` and `target`
  for a matrix) and, if the course has one, the correct answer
  (`correctResponsesPattern`).
* **`result.response`:** the answer in xAPI format, e.g. `o1[,]o3` or
  `r1[.]c2[,]r2[.]c1`; text and code as written, with line breaks.
* **`result.extensions["http://liascript.github.io/extensions/answer"]`:**
  the same answer as plain text, e.g. `Python; HTML` or
  `[x] Task A; [ ] Task B` (not for code, whose response already is plain
  text).
* **`result.success`:** whether a quiz was solved.

Names and options use the course language (`language:` in the course header)
as language key, `en-US` if none is set. Useful CSV columns, e.g. for
[SQL LRS](https://github.com/yetanalytics/lrsql) (*Statement Browser →
Download CSV*), for a course in English:

```
$.object.definition.name.en
$.result.response
$.result.extensions['http://liascript.github.io/extensions/answer']
$.result.success
```

If the course changes after learners started, code of a slide whose code
blocks changed starts afresh; everything else is kept.

Packages exported with earlier versions send generic names (`Slide 13 -
MultipleChoice 2`) and the raw state as response. Learners can switch between
both: the state is restored either way.

### H5P

An [H5P](https://h5p.org) package (`.h5p`) runs as H5P content in Moodle
(H5P activity or content bank), ILIAS, WordPress, Drupal, Lumi and other H5P
platforms. It carries the whole LiaScript runtime as its own library,
`H5P.LiaScript`, so quizzes, code, animations, narration and everything else
work as in the browser.

``` shell
$ liaex -i project/README.md --format h5p --output course
```

`--h5p-height` Height of the course in pixels (default: 600). The H5P
fullscreen button, at the bottom right, shows it on the whole screen.

`--h5p-mastery` Percentage of points needed to pass, e.g. `80` (default:
none, the course is only completed).

#### Installing the library

H5P platforms install the libraries a package brings along, but only for
users allowed to: in Moodle the capability `moodle/h5p:updatelibraries`, which
administrators have; in WordPress and Drupal the right to install libraries
must be switched on. So the first LiaScript package of a platform is uploaded
by an administrator; after that, teachers add their courses like any H5P
content. h5p.com accepts no libraries of its own.

A platform keeps the newest `H5P.LiaScript` it has seen and uses it for every
LiaScript course: its version (`2.2.x` for LiaScript 2.2) grows with every
build of the exporter, so exporting a course again also updates the runtime
of all other LiaScript courses on that platform.

#### What the platform stores

* **Grades:** once every quiz is answered (and every survey submitted), the
  course reports itself `completed` with its points as an xAPI statement, the
  way H5P content does. With `--h5p-mastery` it also reports whether the
  learner passed. Moodle grades the activity from it; its attempts report
  lists every quiz and survey with question, answer and points.
* **Learner state:** answers, surveys, tasks, code and the current slide are
  saved in H5P's user data (in Moodle with the activity setting *Save
  content state*), so the course resumes where the learner left it.
  Moodle starts a new attempt after a result was reported, and with it an
  empty course, as for any H5P content.

#### Limits

H5P accepts only some file types in a package. Images, audio, video, PDFs,
office documents and fonts are copied; **svg images** are embedded into the
Markdown as data URLs; everything else (HTML pages, JavaScript files, …) is
left out with a warning, so a course that loads its own scripts from files
should take them from a URL instead.

Tested with Moodle 4.5 and [h5p-standalone](https://github.com/tunapanda/h5p-standalone).

### Project

Projects are a way to bundle a collection of courses and to make a custom overview page for it.

The input has to be a yaml file that looks like the following one:

```yml
title: >
  <span style="background-color: rgba(0,106,179,0.75); padding: 5px; color: white">
    My personal OER - collection
  </span>

comment: >
  This is used as a subtitle or as a description of your page

logo: https://upload.wikimedia.org/wikipedia/commons/thumb/8/81/Universitaetsbibliothek_Freiberg_Fassade.jpg/1024px-Universitaetsbibliothek_Freiberg_Fassade.jpg

icon: https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/Logo_TU_Bergakademie_Freiberg.svg/242px-Logo_TU_Bergakademie_Freiberg.svg.png

# Optional sticky navigation bar at the top of the page.
# 'brand' is the text/logo shown on the left, 'background' sets the bar color,
# 'theme' controls text contrast (dark = white text, light = dark text).
# Each entry in 'links' becomes a nav item.
navbar:
  brand: My OER Collection
  background: "#0B6E75"   # optional, defaults to #0B6E75
  theme: dark             # dark | light, defaults to dark
  links:
    - label: Home
      url: "#"
    - label: Section 1
      url: "#section-1"
    - label: Section 2
      url: "#section-2"

footer: >
  Simply add a custom footer - that can also contain HTML
  <a href="https://liascript.github.io" target="_blank">Made with LiaScript</a>

# Own design: stylesheets and CSS, added to the <head> after Bootstrap, so
# your rules win without !important. 'link' takes one URL or a list, like the
# LiaScript header. A local file (relative to this yaml) is copied next to the
# generated page, so publishing the output folder is enough.
link:
  - https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap
  - theme.css
style: |
  body { font-family: Inter, sans-serif; }
  .btn-secondary { background: #003366; border-color: #003366; }

# With this settings you can customize social metadata, og-graph for facebook or twitter
# if not present, the title, comment, and logo will be used.
# You can explicitly turn this of with the cmd-parameter --project-no-meta
meta:
  title: OER-Collection
  description: Sammlung der OER Inhalte der Arbeitsgruppe Softwareentwicklung und Robotik (TU Freiberg)
  #image: url

# A collection is where you put all your courses into, all information, such as title, comment, logo, etc.
# will be taken from the links that you provide ...
collection:

  - url: https://raw.githubusercontent.com/LiaScript/docs/master/README.md
  - url: https://raw.githubusercontent.com/LiaBooks/LiaScript-Tutorial/main/README.md
  - url: https://raw.githubusercontent.com/LiaPlayground/LiaScript_WeAreDevelopers2022/main/README.md

  # Additionally it is possible to manually overwrite parameters
  - url: https://raw.githubusercontent.com/LiaPlayground/LiaScript_Tutorial_Kigali/main/README.md
    title: eLearning Africa Workshop 2022
    comment: Shows only an introduction, please follow the links within the course.
    # logo: https://another_image.jpg
    # or leave, so that no card-image is added to your preview-cards
    # logo: 

    # By default, formats that require the repository to be cloned (SCORM12/2004,
    # IMS, Android, xAPI, H5P - see --project-generate-* below) pack the entire cloned
    # repository. If your course only occupies a sub-folder of the repository,
    # set `path` to restrict packing to that folder, just like the `-p/--path`
    # command line option does for single-file exports.
    # path: some/sub-folder

    # You can manually tag courses, if this has not been done within the main comment of the course.
    # By default, these tags will be treated as categories, which can be used to navigate through
    # your courses. To disable this, use the cmd-param --project-no-categories
    # 
    # For smaller overviews, you can also use the --project-category-blur parameter.
    # this will not hide the courses, that do not match, but instead blur them.
    tags:
      - Tutorial
      - LiaScript
      - OER

  - html: >
      <hr>
      <h1>Some content in between</h1>
      
      <p>You can add additional content in between to group your course collections or provide more information.</p>

  # If you want to group multiple courses into one sub-collection, then instead of an "-url:"
  # define another `collection`. All parameters can be changed as above. Additionally you can switch of images or comments,
  # just by adding an empty attribute. And, it is also possible to add tags to every sub-course.
  - title: Prozedurale Programmierung
    comment: todo
    collection:
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_ProzeduraleProgrammierung/master/00_Einfuehrung.md
        #title: Rename the current course
        #logo: Manually set an logo
        #comment: Add a custom description, this will overwrite the comment within the course
        # tags will be used for navigation and searching
        #tags: 
        # - C++
        # - Programmierung
        # - Hardware
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_ProzeduraleProgrammierung/master/01_EingabeAusgabeDatentypen.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_ProzeduraleProgrammierung/master/02_OperatorenKontrollstrukturen.md
      #- url: ...

  # HTML content can be placed between cards
  - html: >
      <hr>
      <h1>Softwareentwicklung</h1>
      
      <p>todo</p>

  - title: Softwareentwicklung
    comment: Todo
    grid: true # if you have larger collections and you want them to appear in a grid and not in a row, with some
               # hidden content, then set the grid-parameter to true.
    collection:
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/00_Einfuehrung.md
        logo: # this is used to empty the default image icon
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/01_Software.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/02_DotNet.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/03_CsharpGrundlagenI.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/04_CsharpGrundlagenII.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/05_CsharpGrundlagenIII.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/06_ProgrammflussUndFunktionen.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/07_OOPGrundlagenI.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/08_OOPGrundlagenII.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/09_Vererbung.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/10_AbstrakteKlassenUndInterfaces.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/11_VersionsverwaltungI.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/12_VersionsverwaltungII.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/13_UML_Modellierung.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/14_UML_ModellierungII.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/15_UML_ModellierungIII.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/16_Testen.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/17_Dokumentation_BuildTools.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/18_ContinuousIntegration.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/19_Generics.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/20_Container.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/21_Delegaten.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/22_Events.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/23_Threads.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/24_Tasks.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/25_LINQ.md
      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/26_DesignPattern.md
        arguments:
          - pdf-format: A3
          - project-generate-scorm2004: true
          - scorm-organization: TU-Bergakademie Freiberg

      - url: https://raw.githubusercontent.com/TUBAF-IfI-LiaScript/VL_Softwareentwicklung/master/27_Anwendungen.md
        arguments:
          - project-generate-pdf: false
```

Basic usage:

``` shell
liaex -i curriculum.yml --format project
```

If you want to add precompiled pdf to every course, then you simply have to add the `--project-generate-pdf` command.
Additionally, you can pass any pdf settings to customize the pdf output.


``` shell
liaex -i curriculum.yml --format project --project-generate-pdf --pdf-format A4
```

As it is depicted in the last part of the yaml file above, you can manually set or change all parameters.
Such as, for which projects you want to generate a pdf and pass also all additional parameters.
Simply pass all arguments as `arguments` with the long name and without the starting dashes.
This way you can generate a very detailed project configuration and overview.

**Project settings:**

**Navbar (YAML key):** Add a `navbar` block to your project YAML to generate a sticky navigation bar at the top of the page:

```yaml
navbar:
  brand: My OER Collection    # text shown on the left side
  background: "#0B6E75"       # optional bar color (default: #0B6E75)
  theme: dark                 # dark (white text) | light (dark text), default: dark
  links:
    - label: Home
      url: "#"
    - label: Section 1
      url: "#section-1"
```

If `navbar` is absent, no navigation bar is rendered.

`--project-no-meta` Disable the generation of meta information for OpenGraph and Twitter-cards.

`--project-no-rdf` Disable the generation of JSON-LD.

`--project-no-categories` Disable the filter for categories/tags.

`--project-category-blur` Instead of hiding courses that do not match a selected category, blur them.

`--project-generate-scorm12` Generate a SCORM 1.2 package for every course. Pass additional SCORM settings alongside this flag.

`--project-generate-scorm2004` Generate a SCORM 2004 package for every course. Pass additional SCORM settings alongside this flag.

`--project-generate-ims` Generate IMS resources for every course. Pass additional IMS settings alongside this flag.

`--project-generate-pdf` PDFs are automatically generated and added to every card. Pass additional PDF settings alongside this flag.

`--project-generate-epub` / `--project-generate-docx` Generate an ePub / DOCX for every course. Pass additional ePub or DOCX settings alongside this flag.

`--project-generate-xapi` / `--project-generate-h5p` / `--project-generate-android` Generate an xAPI package / H5P package / Android APK for every course.

SCORM, IMS, xAPI, H5P and Android packages need the course's repository and are
therefore only generated for courses linked via `raw.githubusercontent.com`.
All generated files are stored in an `assets/` folder next to the output file.

`--project-generate-cache` Only generate new files if they do not already exist.

`--project-search` Enable full-text fuzzy search across all courses and sections. When set, a search index is built from all course titles, section titles, section content, and tags. If a `navbar` is defined, a search icon is added to it. If no navbar is present, a floating search button appears fixed in the bottom-right corner of the page. Searching opens a modal with live fuzzy results, each linking directly to the matching section of the course. The keyboard shortcut **Ctrl+K** (or **Cmd+K**) can be used to open the search from anywhere on the page.


### RDF & JSON-LD

The LiaScript metainformation can be exported to RDF, either as json-ld or as n-quads. The option `--rdf-preview` generates a console output that can be used to inspect the result. Otherwise the result is stored in a file, defined by `-o`, the file-ending is either `.jsonld` or `.nq`, depending on the `--rdf-format`

``` shell
liaex --format rdf --rdf-preview -i https://raw.githubusercontent.com/liaScript/docs/master/README.md

{
  "@context": "http://schema.org",
  "@id": "https://raw.githubusercontent.com/liaScript/docs/master/README.md",
  "@type": "Course",
  "author": {
    "@type": "Person",
    "email": "LiaScript@web.de",
    "name": "André Dietrich"
  },
  "description": "This document shall provide an entire compendium and course on the development of Open-courSes with [LiaScript](https://LiaScript.github.io). As the language and the systems grows, also this document will be updated. Feel free to fork or copy it, translations are very welcome...",
  "image": {
    "@type": "ImageObject",
    "url": "https://liascript.github.io/img/bg-showcase-1.jpg"
  },
  "inLanguage": "en",
  "name": "LiaScript",
  "url": "https://LiaScript.github.io/course/?https://raw.githubusercontent.com/liaScript/docs/master/README.md",
  "version": "22.0.2"
}
```

The result as n-quads looks like this:

``` shell
liaex --format rdf --rdf-preview --rdf-format n-quads -i https://raw.githubusercontent.com/liaScript/docs/master/README.md

<https://raw.githubusercontent.com/liaScript/docs/master/README.md> <http://schema.org/author> _:b0 .
<https://raw.githubusercontent.com/liaScript/docs/master/README.md> <http://schema.org/description> "This document shall provide an entire compendium and course on the development of Open-courSes with [LiaScript](https://LiaScript.github.io). As the language and the systems grows, also this document will be updated. Feel free to fork or copy it, translations are very welcome..." .
<https://raw.githubusercontent.com/liaScript/docs/master/README.md> <http://schema.org/image> _:b1 .
<https://raw.githubusercontent.com/liaScript/docs/master/README.md> <http://schema.org/inLanguage> "en" .
<https://raw.githubusercontent.com/liaScript/docs/master/README.md> <http://schema.org/name> "LiaScript" .
<https://raw.githubusercontent.com/liaScript/docs/master/README.md> <http://schema.org/url> "https://LiaScript.github.io/course/?https://raw.githubusercontent.com/liaScript/docs/master/README.md" .
<https://raw.githubusercontent.com/liaScript/docs/master/README.md> <http://schema.org/version> "22.0.2" .
<https://raw.githubusercontent.com/liaScript/docs/master/README.md> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/Course> .
_:b0 <http://schema.org/email> "LiaScript@web.de" .
_:b0 <http://schema.org/name> "André Dietrich" .
_:b0 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/Person> .
_:b1 <http://schema.org/url> "https://liascript.github.io/img/bg-showcase-1.jpg" .
_:b1 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://schema.org/ImageObject> .
```

If you are working on a local repository and you want to add the remote URL, you can specify `--rdf-url` and run it with a local file as input:

``` shell
liaex --format rdf --rdf-preview -i ../LiaBooks/docs/README.md --rdf-url https://raw.githubusercontent.com/liaScript/docs/master/README.md

{
  "@context": "http://schema.org",
  "@id": "https://raw.githubusercontent.com/liaScript/docs/master/README.md",
  "@type": "Course",
  "author": {
    "@type": "Person",
    "email": "LiaScript@web.de",
    "name": "André Dietrich"
  },
  "description": "This document shall provide an entire compendium and course on the development of Open-courSes with [LiaScript](https://LiaScript.github.io). As the language and the systems grows, also this document will be updated. Feel free to fork or copy it, translations are very welcome...",
  "image": {
    "@type": "ImageObject",
    "url": "https://liascript.github.io/img/bg-showcase-1.jpg"
  },
  "inLanguage": "en",
  "name": "LiaScript",
  "url": "https://LiaScript.github.io/course/?https://raw.githubusercontent.com/liaScript/docs/master/README.md",
  "version": "22.0.2"
}
```

---

Local course but without `--rdf-url`

```
liaex --format rdf --rdf-preview -i ../LiaBooks/docs/README.md

{
  "@context": "http://schema.org",
  "@type": "Course",
  "author": {
    "@type": "Person",
    "email": "LiaScript@web.de",
    "name": "André Dietrich"
  },
  "description": "This document shall provide an entire compendium and course on the development of Open-courSes with [LiaScript](https://LiaScript.github.io). As the language and the systems grows, also this document will be updated. Feel free to fork or copy it, translations are very welcome...",
  "image": {
    "@type": "ImageObject",
    "url": "https://liascript.github.io/img/bg-showcase-1.jpg"
  },
  "inLanguage": "en",
  "name": "LiaScript",
  "version": "22.0.2"
}
```

* `--rdf-type`: By default this type of resource is associated with `Course`, but you can use this param if you want to define `EducationalResource` or something else...
* `--rdf-educationalLevel`: This is currently not defined, but can be injected, typically these are beginner, intermediate, advanced, ...
* `--rdf-license`: Use this to specify the URL of the associated license to your course. This tool will automatically check if there is a LICENSE file in your project root and add this.
* `--rdf-template`: Use a URL or local JSON file as a base template for the RDF output.

#### What LiaScript meta-information is used

``` markdown
<!--
author: Your Name
email: author@email.com
comment: Some basic information about your course
version: 12.0.2
logo: https://someimageURL.jpg
tags: keyword 1, keyword 2, keyword 3
language: en
-->

# Title of the course
...

```

This will be translated to:

``` json
{
  "@context": "http://schema.org",
  "@id": "https://raw.githubusercontent.com/.../master/README.md",
  "@type": "Course",
  "author": {
    "@type": "Person",
    "email": "author@email.com",
    "name": "Your Name"
  },
  "description": "Some basic information about your course",
  "image": {
    "@type": "ImageObject",
    "url": "https://someimageURL.jpg"
  },
  "inLanguage": "en",
  "name": "Title of the course",
  "url": "https://LiaScript.github.io/course/?https://raw.githubusercontent.com/.../master/README.md",
  "version": "12.0.2",
  "keywords": [
    "keyword 1",
    "keyword 2",
    "keyword 3"
  ]
}
```

## GitHub Action

Export your LiaScript courses directly in GitHub workflows with this GitHub Action.

### Quick Start

Add to your `.github/workflows/export.yml`:

```yaml
name: Export Course
on: [push]

jobs:
  export:
    runs-on: ubuntu-latest
    steps:
    - uses: actions/checkout@v4
    
    - name: Export to SCORM
      uses: LiaScript/LiaScript-Exporter@master
      with:
        input-file: 'README.md'
        format: 'scorm1.2'
        output-name: 'my-course'
        scorm-organization: 'My Organization'
    
    - name: Upload SCORM package
      uses: actions/upload-artifact@v4
      with:
        name: scorm-package
        path: '*.zip'
```

### Documentation

For complete GitHub Action documentation, inputs, outputs, and more examples, see: [`action/README.md`](action/README.md)

## Contributions

### Custom extensions

If you are interested in creating integrations for other systems, you can define
custom connectors for your target system. They are located at
[src/javascript/connectors](https://github.com/liaScript/LiaScript/tree/master/src/javascript/connectors).
Each connector is a simple class that inherits from `Base/Connector` and overrides
the relevant methods for the target system.

## LMS Support List

Most of the data is taken from:

* <https://www.ispringsolutions.com/supported-lms>
* <https://en.wikipedia.org/wiki/List_of_learning_management_systems>

| LMS                                | SCORM 1.2 | SCORM 2004 | xAPI    | AICC    | CMI-5 | IMS  | License     |
| ---------------------------------- | --------- | ---------- | ------- | ------- | ----- | ---- | ----------- |
| Abara LMS                          | full      | full       |         |         |       |      |             |
| Absorb LMS                         | full      | full       | full    | full    |       |      |             |
| Academy LMS                        | full      | full       |         |         |       |      |             |
| Academy Of Mine                    | full      | full       | full    |         |       |      |             |
| Accessplanit LMS                   | full      | full       |         |         |       |      |             |
| Accord LMS                         | full      | full       |         |         |       |      |             |
| Activate LMS                       |           | full       |         |         |       |      |             |
| Administrate LMS                   | full      | full       |         |         |       |      |             |
| Adobe Captivate Prime LMS          | full      |            |         |         |       |      |             |
| Agylia LMS                         | full      |            | full    |         |       |      |             |
| Alchemy LMS                        |           | full       |         |         |       |      |             |
| Alumn-e LMS                        | full      |            |         |         |       |      |             |
| aNewSpring LMS                     | full      |            |         |         |       |      |             |
| Asentia LMS                        | full      | full       | full    |         |       |      |             |
| aTutor                             | full      |            |         |         |       | full | open source |
| Axis LMS                           | partial   |            |         |         |       |      |             |
| BIStrainer LMS                     | full      | full       |         |         |       |      |             |
| BizLibrary LMS                     | full      |            |         |         |       |      |             |
| Blackboard LMS                     | full      | full       | partial | full    |       |      |             |
| BlueVolt LMS                       | full      | full       |         | full    |       |      |             |
| BrainCert LMS                      | full      | full       |         |         |       |      |             |
| Bridge LMS                         | full      | full       |         | full    |       |      |             |
| Brightspace LMS                    | full      | full       |         |         |       |      |             |
| Business Training TV (by Vocam)    | full      | full       | full    |         |       |      |             |
| Buzz LMS (by Agilix)               | full      | full       |         | partial |       |      |             |
| Canvas LMS                         | full      | full       |         |         |       |      | open source |
| CERTPOINT Systems Inc.             | full      | full       |         |         |       |      | proprietary |
| Chamilo LMS                        | full      |            |         |         |       | full | open source |
| Claroline                          | full      |            |         |         |       | full | open source |
| Claromentis LMS                    | full      |            |         |         |       |      |             |
| chocolateLMS                       | full      |            |         |         |       |      |             |
| Coggno LMS                         | full      | full       |         |         |       |      |             |
| Cognology LMS                      | full      |            |         |         |       |      |             |
| Collaborator LMS                   | full      | full       |         |         |       |      |             |
| ComplianceWire LMS                 | full      | full       |         |         |       |      |             |
| Cornerstone LMS                    | partial   | full       |         |         |       |      |             |
| CourseMill LMS                     | full      | full       |         |         |       |      |             |
| CoursePark LMS                     | full      | full       |         |         |       |      |             |
| Coursepath LMS                     | full      | full       | full    |         |       |      |             |
| Courseplay LMS                     | full      | full       |         |         |       |      |             |
| CourseSites LMS                    | full      | full       |         |         |       |      |             |
| CrossKnowledge Learning Suite      | full      | full       |         | full    |       |      |             |
| Curatr LMS                         | partial   | partial    | full    |         |       |      |             |
| DigitalChalk LMS                   | full      | no         | full    |         |       |      |             |
| Desire2Learn                       |           | full       |         |         | full  | full | proprietary |
| Docebo LMS                         | full      | full       |         | full    |       |      |             |
| EasyCampus LMS                     | full      |            |         |         |       |      |             |
| eCollege                           |           |            |         |         |       |      | proprietary |
| Edmodo                             |           |            |         |         |       |      | proprietary |
| EduBrite LMS                       | full      | full       |         | full    |       |      |             |
| EducationFolder LMS                |           |            | full    |         |       |      |             |
| EduNxt                             | full      | full       |         |         |       |      | proprietary |
| Eduson LMS                         | partial   |            |         |         |       |      |             |
| Edvance360 LMS                     | full      |            |         |         |       |      |             |
| Effectus LMS                       | full      | full       | full    |         |       |      |             |
| eFront LMS                         | full      |            |         |         |       |      | open source |
| eLeap LMS                          | full      |            |         |         |       |      |             |
| ELMO                               | full      |            |         |         |       |      |             |
| Elsevier Performance Manager LMS   | full      |            |         |         |       |      |             |
| Emtrain LMS                        | full      | full       |         | full    |       |      |             |
| Engrade                            |           |            |         |         |       |      | proprietary |
| eSSential LMS                      | full      |            | full    |         |       |      |             |
| eTraining TV (by Vocam)            | full      | full       | full    |         |       |      |             |
| Evolve LMS                         | full      |            |         |         |       |      |             |
| Exceed LMS                         | full      |            |         |         |       |      |             |
| ExpertusONE LMS                    | full      | full       |         |         |       |      |             |
| EZ LCMS                            | full      | full       |         |         |       |      |             |
| Firmwater LMS                      | full      | full       |         |         |       |      |             |
| Flora                              | full      | full       |         |         |       |      |             |
| Forma LMS                          | full      | full       |         |         |       |      |             |
| Geenio LMS                         | partial   | partial    |         |         |       |      |             |
| GlobalScholar                      |           |            |         |         |       |      | proprietary |
| Glow                               |           |            |         |         |       |      | proprietary |
| GnosisConnect LMS                  | full      | full       |         |         |       |      |             |
| Google Classroom                   | no        | no         | no      |         |       |      |             |
| GoSkills LMS                       | full      | full       | full    |         |       |      |             |
| GO1 LMS                            | full      | full       |         |         |       |      |             |
| GrassBlade LRS                     | full      | full       | full    |         |       |      |             |
| Grovo LMS                          | full      | full       | full    |         |       |      |             |
| GyrusAim LMS                       | full      | full       | full    | full    |       |      |             |
| HealthStream LMS                   | full      | full       |         |         |       |      |             |
| HotChalk                           |           |            |         |         |       |      | proprietary |
| ILIAS LMS                          | full      | full       |         |         |       | full |             |
| iLMS                               | full      | full       |         | full    |       |      | open source |
| IMC Learning Suite                 |           | full       |         |         |       |      |             |
| Informetica LMS                    | full      | full       |         |         |       |      |             |
| Inquisiq R4 LMS                    | full      | full       |         |         |       |      |             |
| Intuition Rubicon LMS              | full      |            |         |         |       |      |             |
| In2itive LMS                       | full      | full       |         |         |       |      |             |
| ISOtrain LMS                       | full      | full       |         | full    |       |      |             |
| iSpring Learn                      | full      | full       |         |         |       |      |             |
| itslearning                        |           |            |         |         |       | full |             |
| JLMS                               | full      | full       | full    | full    |       |      |             |
| JoomlaLMS                          | full      | full       |         |         |       |      |             |
| Kannu                              |           |            |         |         |       |      | proprietary |
| KMI LMS                            | full      |            | full    |         |       |      |             |
| LabVine LMS by LTS Health Learning | full      |            |         |         |       |      |             |
| LAMS                               | partial   |            |         |         |       | full | open source |
| LatitudeLearning LMS               | full      | full       |         |         |       |      |             |
| LearnConnect LMS                   | full      |            |         |         |       |      |             |
| LearnDash LMS                      | no        | no         | no      | full    |       |      |             |
| LearningCart LMS                   | full      | full       |         |         |       |      |             |
| learningCentral LMS                | full      | full       | full    | full    |       |      |             |
| LearningZen LMS                    | full      | full       | full    |         |       |      |             |
| Learning Locker LRS                |           |            | full    |         |       |      |             |
| learnPro LCMS                      | full      |            |         |         |       |      |             |
| LearnUpon LMS                      | full      |            | full    |         |       |      |             |
| LearnWorlds LMS                    | full      | full       |         |         |       |      |             |
| Learn-WiseGo LMS                   |           | full       |         |         |       |      |             |
| LifterLMS                          |           |            | full    |         |       |      |             |
| Litmos LMS                         | full      |            | full    |         |       |      |             |
| LMS365                             | full      | full       |         |         |       |      |             |
| LON-CAPA                           | partial   |            |         |         |       |      | open source |
| MATRIX LMS                         | full      |            |         |         |       |      |             |
| Meridian LMS                       | full      | full       |         |         |       |      |             |
| Mobile Agility LMS                 | full      | full       |         |         |       |      |             |
| Moodle LMS                         | full      | partial    |         | partial |       | full |             |
| MOS Chorus LMS                     |           | full       |         |         |       |      |             |
| Myicourse LMS                      | partial   | partial    |         |         |       |      |             |
| MySkillpad LMS                     | full      | full       |         |         |       |      |             |
| NEO LMS                            | full      |            |         |         |       |      |             |
| NetDimensions Learning             | full      | full       |         | full    |       |      |             |
| Nimble LMS                         | full      |            |         |         |       |      |             |
| Ninth Brain LMS                    | full      | full       | full    |         |       |      |             |
| OLAT LMS                           | full      | full       |         |         |       | full |             |
| OPAL                               | full      | full       |         |         |       | full |             |
| Open edx                           | full      | full       |         |         |       |      | open source |
| OpenOLAT                           | full      |            |         |         |       | full | open source |
| Opigno LMS                         | full      | full       |         |         |       |      |             |
| Oracle Taleo Learn Cloud Service   | full      | full       |         | full    |       |      |             |
| Paradiso LMS                       | full      | full       |         |         |       |      |             |
| Percepium LMS                      | full      | full       |         |         |       |      |             |
| Percolate LMS                      | full      | full       |         |         |       |      |             |
| Prosperity LMS                     | full      | full       |         |         |       |      |             |
| RISC's Virtual Training Assistant  | full      | full       | full    | full    | full  |      |             |
| Saba LMS                           | full      | full       |         | full    |       |      |             |
| Sakai LMS                          | full      | full       |         |         |       |      |             |
| SAP SuccessFactors LMS             | full      | full       |         | full    |       |      | proprietary |
| ScholarLMS                         | full      | full       | full    |         |       |      |             |
| Schoology LMS                      | full      | full       |         |         |       |      | proprietary |
| Schoox LMS                         | full      | full       |         |         |       |      |             |
| ShareKnowledge LMS                 | full      | full       |         |         |       |      |             |
| Shika LMS                          | full      | full       |         |         |       |      |             |
| SilkRoad LMS                       | full      | full       |         | full    |       |      |             |
| Simplify LMS                       | full      |            | full    |         |       |      |             |
| Skilljar LMS                       | full      |            |         |         |       |      |             |
| Skillsoft                          |           |            |         |         |       |      | proprietary |
| SkillsServe LMS                    | full      | full       |         |         |       |      |             |
| SmarterU LMS                       | full      | full       |         | full    |       |      |             |
| Spongelab                          |           |            |         |         |       |      | proprietary |
| SuccessFactors                     |           |            |         |         |       |      | proprietary |
| SumTotal LMS (by SkillSoft)        | full      | full       |         | full    |       |      | proprietary |
| SWAD                               |           |            |         |         |       |      | open source |
| SwiftLMS                           | full      | full       |         |         |       |      |             |
| Syberworks LMS                     |           |            |         |         |       |      |             |
| Syfadis Suite LMS                  | full      | full       |         |         |       |      |             |
| Thinking Cap LMS                   | full      | full       |         |         |       |      |             |
| TalentLMS                          | full      | no         | full    |         |       |      |             |
| Taleo                              | full      | full       |         | partial |       |      | proprietary |
| TCManager LMS                      | full      |            |         |         |       |      |             |
| Techniworks LMS                    | full      | full       |         |         |       |      |             |
| Thinkific LMS                      |           |            |         |         |       |      |             |
| TOPYX LMS                          | full      | full       |         |         |       |      |             |
| Torch LMS                          | full      | full       | full    | full    |       |      |             |
| Totara LMS                         | full      |            |         |         |       |      |             |
| Udutu LMS                          | full      | full       |         |         |       |      |             |
| UpGraduate LMS                     | full      | full       | full    | full    |       |      |             |
| UpsideLMS                          | full      | full       | partial |         |       |      |             |
| Uzity                              |           |            |         |         |       |      | proprietary |
| ViewCentral LMS                    | full      |            |         |         |       |      |             |
| viLMS                              | full      | full       |         |         |       |      |             |
| Vowel LMS                          | full      | full       |         |         |       |      |             |
| Watershed LRS                      |           |            | full    |         |       |      |             |
| Wax LRS                            |           |            | full    |         |       |      |             |
| WBTServer LMS                      |           | full       |         |         |       |      |             |
| WebCampus LMS                      | full      |            |         |         |       |      |             |
| WeBWorK                            |           |            |         |         |       |      | open source |
| WestNet MLP                        | partial   | partial    | partial |         |       |      |             |
| wizBank e-Learning Platform        | full      | full       |         |         |       |      |             |
| WizIQ LMS                          | partial   | partial    |         |         |       |      |             |
| Workday LMS                        | full      | full       |         |         |       |      |             |
| WorkWize LMS                       | full      |            |         |         |       |      |             |
| xapiapps LMS                       | full      | full       | full    |         |       |      |             |
| 360Learning LMS                    | full      | full       |         |         |       |      |             |
