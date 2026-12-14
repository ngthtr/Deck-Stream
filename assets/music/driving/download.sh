#!/bin/sh
# Tải nhạc playlist "Driving" (nghệ sĩ US / UK phát hành theo Creative Commons) từ archive.org vào thư mục này.
# File đã có thì bỏ qua. Giấy phép từng bài: README.txt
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
get one-big-holiday.mp3 'https://archive.org/download/The_WIRED_CD_Rip_Sample_Mash_Share-2769/My_Morning_Jacket_-_04_-_One_Big_Holiday.mp3'
get revenge.mp3 'https://archive.org/download/The_WIRED_CD_Rip_Sample_Mash_Share-2769/Spoon_-_05_-_Revenge.mp3'
get looking-up-in-heaven.mp3 'https://archive.org/download/The_WIRED_CD_Rip_Sample_Mash_Share-2769/Paul_Westerberg_-_10_-_Looking_Up_in_Heaven.mp3'
get discipline.mp3 'https://archive.org/download/The_Slip-2640/Nine_Inch_Nails_-_04_-_Discipline.mp3'
get echoplex.mp3 'https://archive.org/download/The_Slip-2640/Nine_Inch_Nails_-_05_-_Echoplex.mp3'
get letting-you.mp3 'https://archive.org/download/The_Slip-2640/Nine_Inch_Nails_-_03_-_Letting_You.mp3'
get head-down.mp3 'https://archive.org/download/The_Slip-2640/Nine_Inch_Nails_-_06_-_Head_Down.mp3'
get code-monkey.mp3 'https://archive.org/download/JocoLooksBack/01CodeMonkey.mp3'
get good-morning-tucson.mp3 'https://archive.org/download/ArtificialHeart/11GoodMorningTucson.mp3'
get nemeses.mp3 'https://archive.org/download/ArtificialHeart/03NemesesfeaturingJohnRoderick.mp3'
get the-world-belongs-to-you.mp3 'https://archive.org/download/ArtificialHeart/04TheWorldBelongsToYou.mp3'
get go.mp3 'https://archive.org/download/JoshWoodwardSelection/06-JoshWoodward-TheSimpleLife-02-Go.mp3'
get saturday.mp3 'https://archive.org/download/JoshWoodwardSelection/07-JoshWoodward-TheSimpleLife-03-Saturday.mp3'
get morning-blue.mp3 'https://archive.org/download/JoshWoodwardSelection/08-JoshWoodward-TheSimpleLife-08-MorningBlue.mp3'
get cherubs.mp3 'https://archive.org/download/JoshWoodwardSelection/01-JoshWoodward-Ashes-02-Cherubs.mp3'
get fake-french.mp3 'https://archive.org/download/The_WIRED_CD_Rip_Sample_Mash_Share-2769/Le_Tigre_-_09_-_Fake_French.mp3'
get now-get-busy.mp3 'https://archive.org/download/The_WIRED_CD_Rip_Sample_Mash_Share-2769/Beastie_Boys_-_01_-_Now_Get_Busy.mp3'
get dc-3000.mp3 'https://archive.org/download/The_WIRED_CD_Rip_Sample_Mash_Share-2769/Thievery_Corporation_-_08_-_DC_3000.mp3'
get my-fair-lady.mp3 'https://archive.org/download/The_WIRED_CD_Rip_Sample_Mash_Share-2769/David_Byrne_-_02_-_My_Fair_Lady.mp3'
get heartbeat-of-the-earth.mp3 'https://archive.org/download/Inkubus_Sukkubus/inkubussukkubus_heartbeatoftheearth.mp3'
get pagan-born.mp3 'https://archive.org/download/Inkubus_Sukkubus/inkubussukkubus_paganborn.mp3'
get these-days.mp3 'https://archive.org/download/Only_The_Missle-5035/Robin_Grey_-_01_-_These_Days.mp3'
exit $fail
