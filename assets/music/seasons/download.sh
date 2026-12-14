#!/bin/sh
# Tải nhạc playlist "Seasons" (Kevin MacLeod, CC BY 4.0) từ incompetech.com vào thư mục này.
# File đã có thì bỏ qua.
cd "$(dirname "$0")" || exit 1
fail=0
get() {
  [ -s "$1" ] && return 0
  echo "Downloading $1"
  curl -fL --retry 3 -o "$1.part" "$2" || { rm -f "$1.part"; fail=1; return; }
  # Bản gốc 320 kb/s; có ffmpeg thì nén còn 128 kb/s cho nhẹ trên điện thoại cũ
  if command -v ffmpeg >/dev/null 2>&1 &&
    ffmpeg -v error -y -i "$1.part" -map 0:a -c:a libmp3lame -b:a 128k -map_metadata 0 -f mp3 "$1.tmp"; then
    rm -f "$1.part" && mv "$1.tmp" "$1"
  else
    rm -f "$1.tmp" && mv "$1.part" "$1"
  fi
}
get cherry-blossom.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Cherry%20Blossom.mp3'
get morning.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Morning.mp3'
get carefree.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Carefree.mp3'
get easy-lemon.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Easy%20Lemon.mp3'
get summer-day.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Summer%20Day.mp3'
get sunshine.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Sunshine%20A.mp3'
get bossa-antigua.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Bossa%20Antigua.mp3'
get island-meet-and-greet.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Island%20Meet%20and%20Greet.mp3'
get autumn-day.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Autumn%20Day.mp3'
get past-sadness.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Past%20Sadness.mp3'
get late-night-radio.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Late%20Night%20Radio.mp3'
get dreamer.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Dreamer.mp3'
get winter-reflections.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Winter%20Reflections.mp3'
get frost-waltz.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Frost%20Waltz.mp3'
get the-snow-queen.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/The%20Snow%20Queen.mp3'
get peaceful-desolation.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Peaceful%20Desolation.mp3'
get rains-will-fall.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Rains%20Will%20Fall.mp3'
get luminous-rain.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Luminous%20Rain.mp3'
get night-in-venice.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Night%20in%20Venice.mp3'
get floating-cities.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Floating%20Cities.mp3'
get thunderbird.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Thunderbird.mp3'
get thunder-dreams.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Thunder%20Dreams.mp3'
get almost-bliss.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Almost%20Bliss.mp3'
get night-vigil.mp3 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Night%20Vigil.mp3'
exit $fail
