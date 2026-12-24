#!/bin/sh
# Записи для проверки: с тегами и обложкой, без тегов, видео со звуком.
set -e
mkdir -p "$1"; cd "$1"
ff="ffmpeg -loglevel error -y"
$ff -f lavfi -i "gradients=s=600x600:c0=0x5b2a86:c1=0xff9a8b:duration=1" -frames:v 1 cover.jpg
$ff -f lavfi -i "sine=330:duration=9" -i cover.jpg -map 0 -map 1 -c:a libmp3lame -b:a 128k -c:v copy -id3v2_version 3 -metadata title="Песня с обложкой" -metadata artist="Проверка" -disposition:v attached_pic a-song.mp3
$ff -f lavfi -i "sine=440:duration=12" -c:a aac -metadata title="Вторая песня" -metadata artist="Проверка" b-song.m4a
$ff -f lavfi -i "testsrc2=s=640x360:r=25:duration=30" -f lavfi -i "sine=550:duration=30" -c:v libx264 -pix_fmt yuv420p -g 25 -c:a aac -shortest -movflags +faststart c-video.mp4
rm cover.jpg; ls -la
