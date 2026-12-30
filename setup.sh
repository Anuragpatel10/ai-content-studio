#!/usr/bin/env bash
# Sets up Content Studio on another computer: Ubuntu, Debian, or Windows with WSL 2. It installs what git does not hold.
# It can be started again at any time: what is there already is left alone.
#
#   ./setup.sh                 install, and ask before each large part
#   ./setup.sh --yes           install everything without questions (the speech model only with an NVIDIA card)
#   ./setup.sh --basic         only what videos need: no Blender, no browser, no speech model
#   ./setup.sh --check         only show what is there and what is missing
#   ./setup.sh --pack [file]   put your own data (database, pictures, voices, films) into one file, on the old computer
#   ./setup.sh --data <file>   install, then bring in that data
set -Eeuo pipefail
umask 022
ROOT="$(cd "$(dirname "$(realpath "${BASH_SOURCE[0]}")")" && pwd)"; cd "$ROOT"

NODE=26; NVM=v0.42.0
MONGO=9.0; MONGO_KEY=B3B42B6C39E5CDDEC0A27E3CF366D55B602E502D
BLENDER=4.5.18; BLENDER_SHA=1109ac2261edee8d1074283ddefc6f150a7590e1d6c73ac00144ce64cc81ffad
DB_NAME=content_studio
# Your own data besides the database; a folder may also be a link to another drive. Programs and models are not in this list, because they can be downloaded again.
DATA=(server/uploads server/.data/audio server/.data/renders server/.data/voice-studio server/.data/voice-samples projects library)

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok() { printf '  \033[32mok\033[0m       %s\n' "$*"; }
miss() { printf '  \033[33mmissing\033[0m  %s\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
LATER=(); later() { printf '  \033[33mnot done\033[0m %s\n' "$*"; LATER+=("$*"); }
usage() { sed -n '2,/^set /p' "${BASH_SOURCE[0]}" | sed '$d; s/^# \{0,1\}//'; }

MODE=install; YES=; BASIC=; FILE=
while (($#)); do
  case $1 in
    -y|--yes) YES=1 ;;
    --basic) BASIC=1 ;;
    --check) MODE=check ;;
    --pack) MODE=pack; if [[ ${2:-} && ${2:-} != -* ]]; then FILE=$2; shift; fi ;;
    --data) FILE=${2:-}; [[ $FILE ]] || die '--data needs the file made with --pack'; shift ;;
    -h|--help) usage; exit ;;
    *) usage; die "Unknown option: $1" ;;
  esac
  shift
done

# Yes, unless the answer starts with n. Without a terminal, only --yes counts.
ask() {
  [[ $YES ]] && return 0
  [[ -t 0 ]] || return 1
  local a; read -r -p "  $1 [Y/n] " a; [[ ! $a =~ ^[nN] ]]
}
root() { if ((EUID == 0)); then "$@"; else sudo "$@"; fi; }
answers() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
load_nvm() { export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"; if [[ -s $NVM_DIR/nvm.sh ]]; then set +eu; . "$NVM_DIR/nvm.sh"; set -eu; fi; }
node_ok() { have node && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)'; }
blender_ok() { [[ -x .tools/blender/blender ]] || have blender; }
shell_bin() { find "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" -type f \( -name chrome-headless-shell -o -name headless_shell \) 2>/dev/null | sort | tail -1; }
# The libraries in .tools/syslibs are for computers without administrator rights (movie/INSTALLATION.md).
with_libs() { LD_LIBRARY_PATH="$ROOT/.tools/syslibs/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" "$@"; }
browser_ok() { local b; b=$(shell_bin); [[ $b ]] && with_libs "$b" --version >/dev/null 2>&1; }
voice_ok() { [[ -f .tools/voice/env/.studio && -f server/.data/voice-models/voxcpm2/model.safetensors ]]; }
gpu_mb() { have nvidia-smi && nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | sort -n | tail -1 || true; }

check() {
  say 'What is on this computer'
  if node_ok; then ok "Node.js $(node -v)"; else miss 'Node.js 22.18 or newer'; fi
  if [[ -d node_modules && -d node_modules/express ]]; then ok 'Packages of the app'; else miss 'Packages of the app (npm install)'; fi
  if answers 27017; then ok 'MongoDB answers'; else miss 'MongoDB on port 27017'; fi
  if have mongodump && have mongorestore; then ok 'MongoDB tools, for backups'; else miss 'MongoDB tools, for backups'; fi
  if have claude || have codex; then ok 'Claude Code or Codex'; else miss 'Claude Code or Codex, for scripts and pictures'; fi
  if browser_ok; then ok 'Browser for AI studio films'; else miss 'Browser for AI studio films'; fi
  if blender_ok; then ok 'Blender for 3D films'; else miss 'Blender for 3D films'; fi
  if voice_ok; then ok 'Speech model for voices with feeling'; else miss 'Speech model for voices with feeling'; fi
}

# --- Your own data --------------------------------------------------------------------------------------------------
# The address can hold a password, so it goes into a private file and not on the command line.
mongo_conf() {
  local uri=${MONGODB_URI:-}
  if [[ ! $uri && -f server/.env ]]; then uri=$(sed -n 's/^MONGODB_URI=//p' server/.env | tail -1 | sed "s/^[\"']//; s/[\"']\$//"); fi
  printf 'uri: "%s"\n' "${uri:-mongodb://127.0.0.1:27017/$DB_NAME}" >"$1"
}
TMP=; trap '[[ ! $TMP ]] || rm -rf "$TMP"' EXIT
private_tmp() { TMP=$(mktemp -d "$ROOT/.setup-XXXXXX"); chmod 700 "$TMP"; }

pack() {
  have mongodump || die 'mongodump is missing. Install the package mongodb-database-tools.'
  local to there=() d; to=$(realpath -m "${FILE:-$HOME/content-studio-data-$(date +%F).tar}")
  [[ ! -e $to ]] || die "$to exists already. Choose another name."
  private_tmp; mongo_conf "$TMP/conf.yaml"
  say 'Packing your data'
  mongodump --config="$TMP/conf.yaml" --gzip --archive="$TMP/database.archive.gz" --quiet || die 'The database could not be read. Is MongoDB running?'
  ok 'Database'
  for d in "${DATA[@]}"; do if [[ -d $d ]]; then there+=("$d"); ok "$d ($(du -shL "$d" | cut -f1))"; fi; done
  (umask 077; tar -chf "$to.part" --exclude='server/.data/voice-studio/tmp' -C "$TMP" database.archive.gz -C "$ROOT" "${there[@]}") || { rm -f "$to.part"; die 'The file could not be written.'; }
  mv "$to.part" "$to"
  say "Done: $to ($(du -h "$to" | cut -f1))"
  echo 'It holds your voices, films and texts. Keep it private, and do not put it on GitHub.'
  [[ ! -f server/.env ]] || echo 'server/.env is not in it, because it can hold keys. Copy it yourself.'
  echo 'On the other computer:  ./setup.sh --data <this file>'
}

data_check() {
  [[ -f $FILE ]] || die "This file does not exist: $FILE"
  FILE=$(realpath "$FILE")
  local names; names=$(tar -tf "$FILE") || die 'This is not a file made with --pack.'
  grep -qx 'database.archive.gz' <<<"$names" || die 'This is not a file made with --pack.'
  if grep -qvE '^(database\.archive\.gz|(server/uploads|server/\.data/(audio|renders|voice-studio|voice-samples)|projects|library)(/.*)?)$' <<<"$names" || grep -qE '(^|/)\.\.(/|$)' <<<"$names"; then die 'The file holds something that does not belong there. Nothing was changed.'; fi
}
# Never overwrites work that is already on this computer.
restore() {
  say 'Bringing in your data'
  answers "${PORT:-4000}" && die 'The app is running. Stop it first, then start this again.'
  local d there=()
  for d in "${DATA[@]}"; do if [[ -d $d && $(ls -A "$d") ]]; then die "There are already files in $d. Nothing was changed. This is only for a new installation."; fi; done
  private_tmp; mongo_conf "$TMP/conf.yaml"
  (cd server && node --input-type=module -e '
    import mongoose from "mongoose"; import fs from "node:fs";
    await mongoose.connect(JSON.parse(fs.readFileSync(process.argv[1], "utf8").replace(/^uri: /, "")), { serverSelectionTimeoutMS: 8000 });
    let n = 0; for (const c of ["channels", "videos", "characters", "voiceprofiles", "movie_projects"]) n += await mongoose.connection.collection(c).countDocuments();
    await mongoose.disconnect(); process.exit(n ? 3 : 0);' "$TMP/conf.yaml") || { (($? == 3)) && die 'The database on this computer already has channels, videos or films. Nothing was changed.'; die 'The database does not answer.'; }
  tar -xf "$FILE" -C "$TMP" --no-same-owner --warning=no-timestamp
  mongorestore --config="$TMP/conf.yaml" --drop --gzip --archive="$TMP/database.archive.gz" --quiet || die 'The database could not be restored. No files were copied; start this again.'
  ok 'Database'
  for d in "${DATA[@]}"; do if [[ -d $TMP/$d ]]; then there+=("$d"); mkdir -p "$(dirname "$d")"; if [[ -d $d ]]; then rmdir "$d"; fi; mv "$TMP/$d" "$d"; fi; done
  ok "Files: ${there[*]:-none}"
}

# --- Programs -------------------------------------------------------------------------------------------------------
apt_ready() {
  have apt-get || return 1
  ((EUID == 0)) || have sudo || return 1
}
system_tools() {
  local need=() p
  for p in curl git gpg xz python3; do have "$p" || need+=("$p"); done
  if have apt-get && [[ $(ldconfig -p 2>/dev/null) != *libatomic.so.1* ]]; then need+=(libatomic1); fi # Node.js needs it
  ((${#need[@]})) || return 0
  say 'Small system tools'
  apt_ready || die "Please install these yourself, then start this again: ${need[*]}"
  root apt-get update -q; root apt-get install -y -q ca-certificates curl git gnupg xz-utils python3 libatomic1
}
node_step() {
  say 'Node.js'; load_nvm
  if node_ok; then ok "$(node -v)"; return; fi
  if ! have nvm; then
    ask "Install Node.js $NODE with nvm, in your home folder?" || die 'Node.js 22.18 or newer is needed. Install it and start this again.'
    curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/$NVM/install.sh" | bash; load_nvm
  fi
  set +eu; nvm install "$NODE" && nvm alias default "$NODE"; set -eu
  node_ok || die 'Node.js could not be installed.'; ok "$(node -v)"
}
mongo_step() {
  say 'MongoDB'
  if ! answers 27017 && ! have mongod || ! have mongodump; then
    local id='' code='' part key
    if [[ -r /etc/os-release ]]; then id=$(. /etc/os-release; echo "${ID:-}"); code=$(. /etc/os-release; echo "${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"); [[ $id == debian ]] || { [[ -n $(. /etc/os-release; echo "${UBUNTU_CODENAME:-}") ]] && id=ubuntu; } || true; fi
    [[ $id == debian ]] && part=main || part=multiverse
    if ! apt_ready || [[ $id != ubuntu && $id != debian ]] || ! curl -fsIL -o /dev/null "https://repo.mongodb.org/apt/$id/dists/$code/mongodb-org/$MONGO/Release"; then
      die 'MongoDB has no automatic installation for this system. Install it with its database tools, then start this again: https://www.mongodb.com/docs/manual/administration/install-community/'
    fi
    ask "Install MongoDB $MONGO and its tools? This asks for your administrator password." || die 'The app needs MongoDB.'
    private_tmp; curl -fsSL https://pgp.mongodb.com/server-9.asc -o "$TMP/key.asc"
    key=$(gpg --homedir "$TMP" --show-keys --with-colons "$TMP/key.asc" 2>/dev/null | awk -F: '$1=="fpr"{print $10; exit}')
    [[ $key == "$MONGO_KEY" ]] || die 'The signing key of MongoDB is not the expected one. Nothing was installed.'
    gpg --homedir "$TMP" --dearmor <"$TMP/key.asc" >"$TMP/key.gpg" 2>/dev/null
    root install -m 644 "$TMP/key.gpg" /usr/share/keyrings/mongodb-server-9.gpg; rm -rf "$TMP"; TMP=
    echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-9.gpg ] https://repo.mongodb.org/apt/$id $code/mongodb-org/$MONGO $part" | root tee "/etc/apt/sources.list.d/mongodb-org-$MONGO.list" >/dev/null
    root apt-get update -q; if answers 27017; then root apt-get install -y -q mongodb-database-tools; else root apt-get install -y -q mongodb-org; fi
  fi
  if ! answers 27017; then
    if [[ -d /run/systemd/system ]]; then root systemctl enable --now mongod || true; fi
    for _ in {1..20}; do if answers 27017; then break; fi; sleep 1; done
  fi
  if answers 27017; then ok 'It answers on port 27017'
  elif [[ -f server/.env ]] && grep -q '^MONGODB_URI=.' server/.env; then ok 'server/.env names another one'
  else die 'MongoDB is installed but does not run. In WSL, add "[boot]" and "systemd=true" to /etc/wsl.conf, run "wsl --shutdown" in Windows, and start this again.'; fi
}
packages_step() { say 'Packages of the app'; npm install --no-audit --no-fund; ok 'npm install'; }
ai_step() {
  say 'Claude Code or Codex'
  export PATH="$HOME/.local/bin:$PATH"
  if have claude || have codex; then ok 'Installed'; return; fi
  if ask 'Install Claude Code, with the installer from claude.ai? It writes scripts and draws pictures.'; then curl -fsSL https://claude.ai/install.sh | bash || true; fi
  if have claude; then ok 'Installed'; else later 'Claude Code or Codex. Without one, no scripts and pictures are made: https://claude.com/claude-code'; fi
}
browser_step() {
  say 'Browser for AI studio films'
  if browser_ok; then ok 'Installed'; return; fi
  ask 'Download it (about 120 MB)? Its system libraries ask for your administrator password.' || { later 'The browser for AI studio films'; return; }
  npx playwright-core install --with-deps chromium-headless-shell || npx playwright-core install chromium-headless-shell || true
  if browser_ok; then ok 'It starts'; else later 'The browser does not start yet. See movie/INSTALLATION.md, "Without root"'; fi
}
blender_step() {
  say 'Blender for 3D films'
  if blender_ok; then ok 'Installed'; return; fi
  if [[ $(uname -m) != x86_64 ]]; then later 'Blender: this script only has the one for 64-bit Intel and AMD'; return; fi
  ask "Download Blender $BLENDER (about 400 MB, 1.2 GB on the disk)?" || { later 'Blender for 3D films'; return; }
  private_tmp; local f=blender-$BLENDER-linux-x64
  if curl -fL --retry 3 -o "$TMP/$f.tar.xz" "https://download.blender.org/release/Blender${BLENDER%.*}/$f.tar.xz" && echo "$BLENDER_SHA  $TMP/$f.tar.xz" | sha256sum -c --quiet -; then
    tar -xf "$TMP/$f.tar.xz" -C "$TMP"; mkdir -p .tools; mv "$TMP/$f" .tools/blender
  else later 'Blender could not be downloaded, or the file was damaged'; rm -rf "$TMP"; TMP=; return; fi
  rm -rf "$TMP"; TMP=
  if ! with_libs .tools/blender/blender --version >/dev/null 2>&1 && apt_ready; then root apt-get install -y -q libx11-6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libxkbcommon0 libsm6 libice6 libgl1 libegl1 || true; fi
  if with_libs .tools/blender/blender --version >/dev/null 2>&1; then ok "Blender $BLENDER"; else later 'Blender does not start yet. See movie/BLENDER_SETUP.md'; fi
}
voice_step() {
  say 'Speech model for voices with feeling'
  if voice_ok; then ok 'Installed'; return; fi
  local mb free; mb=$(gpu_mb); free=$(df -Pk "$ROOT" | awk 'NR==2{print int($4/1048576)}')
  if [[ $(uname -m) != x86_64 || ! ${mb:-} =~ ^[0-9]+$ ]] || ((mb < 7500)); then later 'Voices with feeling need an NVIDIA card with 8 GB. The simple voices work without it'; return; fi
  if ((free < 25)); then later "Voices with feeling need 15 GB and some room to work, and only $free GB are free"; return; fi
  ask 'Download it (about 8 GB, 15 GB on the disk)? It can take a long time.' || { later 'Voices with feeling. Install them later with: npm run voice:install'; return; }
  if npm run --silent voice:install; then ok 'Installed'; else later 'Voices with feeling. Continue with: npm run voice:install'; fi
}

case $MODE in
  check) load_nvm; PATH="$HOME/.local/bin:$PATH"; check; exit ;;
  pack) pack; exit ;;
esac
[[ $(uname -s) == Linux ]] || die 'This script is for Linux and for WSL 2 on Windows. See README.md for other systems.'
[[ ! $FILE ]] || data_check
system_tools
node_step
packages_step
mongo_step
[[ ! $FILE ]] || restore
ai_step
if [[ ! $BASIC ]]; then browser_step; blender_step; voice_step; fi
check
if ((${#LATER[@]})); then say 'Not done'; printf '  - %s\n' "${LATER[@]}"; fi
say 'Next'
echo '  1. Sign in once: run "claude" and type /login, or run "codex login".'
echo '  2. Start the app:  npm run dev    and open http://localhost:5173'
echo '     If npm is not found, open a new terminal first.'
