# Sourced by env.sh, and by dev.sh before it takes a picture: what you always want, from app/local.env. What is set outside counts more.
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
if [ -f "$HERE/local.env" ]; then
  while IFS='=' read -r name value || [ -n "$name" ]; do
    case $name in JIDAI_*) [ -n "${!name+set}" ] || export "$name=$value" ;; esac
  done <"$HERE/local.env"
fi
