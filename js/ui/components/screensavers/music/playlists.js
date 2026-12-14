// playlists.js — Danh sách nhạc phát kèm màn hình chờ (tab cuối).
// Nhạc phát NGAY TRÊN ĐIỆN THOẠI và độc lập với hoạt cảnh: list nào cũng mở được ở hoạt cảnh nào.
//
// App không kèm file nhạc trên git. Driving / Seasons: chạy assets/music/<dir>/download.sh.
// List khác (bản quyền): chép file của bạn vào assets/music/<dir>/ đúng tên `file` bên dưới
// (xem assets/music/<dir>/README.txt). Bài thiếu file sẽ tự bị bỏ qua khi phát.
//
// Muốn thêm list mới: thêm một object vào PLAYLISTS, mỗi bài { id, title, artist, file, group? }.
// `group` là tiêu đề nhóm trong bảng chọn (bỏ trống = không chia nhóm).

/**
 * @typedef {{id:string, title:string, artist:string, file:string, group?:string}} Track
 * @typedef {{id:string, name:string, dir:string, tracks:Track[]}} Playlist
 */

function t(group, title, artist, file) {
  return { id: file.replace(/\.[^.]+$/, ''), title, artist, file, group };
}

/**
 * Nhạc US / UK để nghe lúc lái xe — nghệ sĩ tự phát hành theo Creative Commons
 * (giấy phép từng bài: assets/music/driving/README.txt). Tải file: sh assets/music/driving/download.sh
 */
const DRIVING = {
  id: 'driving',
  name: 'Driving',
  dir: 'driving',
  tracks: [
    t('US · Rock', 'One Big Holiday', 'My Morning Jacket', 'one-big-holiday.mp3'),
    t('US · Rock', 'Revenge!', 'Spoon', 'revenge.mp3'),
    t('US · Rock', 'Looking Up in Heaven', 'Paul Westerberg', 'looking-up-in-heaven.mp3'),
    t('US · Rock', 'Discipline', 'Nine Inch Nails', 'discipline.mp3'),
    t('US · Rock', 'Echoplex', 'Nine Inch Nails', 'echoplex.mp3'),
    t('US · Rock', 'Letting You', 'Nine Inch Nails', 'letting-you.mp3'),
    t('US · Rock', 'Head Down', 'Nine Inch Nails', 'head-down.mp3'),

    t('US · Pop & Indie', 'Code Monkey', 'Jonathan Coulton', 'code-monkey.mp3'),
    t('US · Pop & Indie', 'Good Morning Tucson', 'Jonathan Coulton', 'good-morning-tucson.mp3'),
    t('US · Pop & Indie', 'Nemeses', 'Jonathan Coulton ft. John Roderick', 'nemeses.mp3'),
    t('US · Pop & Indie', 'The World Belongs to You', 'Jonathan Coulton', 'the-world-belongs-to-you.mp3'),
    t('US · Pop & Indie', 'Go', 'Josh Woodward', 'go.mp3'),
    t('US · Pop & Indie', 'Saturday', 'Josh Woodward', 'saturday.mp3'),
    t('US · Pop & Indie', 'Morning Blue', 'Josh Woodward', 'morning-blue.mp3'),
    t('US · Pop & Indie', 'Cherubs', 'Josh Woodward', 'cherubs.mp3'),
    t('US · Pop & Indie', 'Fake French', 'Le Tigre', 'fake-french.mp3'),

    t('US · Groove', 'Now Get Busy', 'Beastie Boys', 'now-get-busy.mp3'),
    t('US · Groove', 'DC 3000', 'Thievery Corporation', 'dc-3000.mp3'),
    t('US · Groove', 'My Fair Lady', 'David Byrne', 'my-fair-lady.mp3'),

    t('UK', 'Heartbeat of the Earth', 'Inkubus Sukkubus', 'heartbeat-of-the-earth.mp3'),
    t('UK', 'Pagan Born', 'Inkubus Sukkubus', 'pagan-born.mp3'),
    t('UK', 'These Days', 'Robin Grey', 'these-days.mp3'),
  ],
};

/**
 * Bốn mùa & thời tiết — nhạc Kevin MacLeod (incompetech.com), giấy phép CC BY 4.0
 * (ghi công: assets/music/seasons/README.txt). Tải file: sh assets/music/seasons/download.sh
 */
const SEASONS = {
  id: 'seasons',
  name: 'Seasons',
  dir: 'seasons',
  tracks: [
    t('Spring', 'Cherry Blossom', 'Kevin MacLeod', 'cherry-blossom.mp3'),
    t('Spring', 'Morning', 'Kevin MacLeod', 'morning.mp3'),
    t('Spring', 'Carefree', 'Kevin MacLeod', 'carefree.mp3'),
    t('Spring', 'Easy Lemon', 'Kevin MacLeod', 'easy-lemon.mp3'),

    t('Summer', 'Summer Day', 'Kevin MacLeod', 'summer-day.mp3'),
    t('Summer', 'Sunshine', 'Kevin MacLeod', 'sunshine.mp3'),
    t('Summer', 'Bossa Antigua', 'Kevin MacLeod', 'bossa-antigua.mp3'),
    t('Summer', 'Island Meet and Greet', 'Kevin MacLeod', 'island-meet-and-greet.mp3'),

    t('Autumn', 'Autumn Day', 'Kevin MacLeod', 'autumn-day.mp3'),
    t('Autumn', 'Past Sadness', 'Kevin MacLeod', 'past-sadness.mp3'),
    t('Autumn', 'Late Night Radio', 'Kevin MacLeod', 'late-night-radio.mp3'),
    t('Autumn', 'Dreamer', 'Kevin MacLeod', 'dreamer.mp3'),

    t('Winter', 'Winter Reflections', 'Kevin MacLeod', 'winter-reflections.mp3'),
    t('Winter', 'Frost Waltz', 'Kevin MacLeod', 'frost-waltz.mp3'),
    t('Winter', 'The Snow Queen', 'Kevin MacLeod', 'the-snow-queen.mp3'),
    t('Winter', 'Peaceful Desolation', 'Kevin MacLeod', 'peaceful-desolation.mp3'),

    t('Rain', 'Rains Will Fall', 'Kevin MacLeod', 'rains-will-fall.mp3'),
    t('Rain', 'Luminous Rain', 'Kevin MacLeod', 'luminous-rain.mp3'),
    t('Rain', 'Night in Venice', 'Kevin MacLeod', 'night-in-venice.mp3'),
    t('Rain', 'Floating Cities', 'Kevin MacLeod', 'floating-cities.mp3'),

    t('Storm', 'Thunderbird', 'Kevin MacLeod', 'thunderbird.mp3'),
    t('Storm', 'Thunder Dreams', 'Kevin MacLeod', 'thunder-dreams.mp3'),
    t('Storm', 'Almost Bliss', 'Kevin MacLeod', 'almost-bliss.mp3'),
    t('Storm', 'Night Vigil', 'Kevin MacLeod', 'night-vigil.mp3'),
  ],
};

/** GTA VI — các bài Rockstar đã công bố (2 trailer, The Extended Look, singles của The Album). */
const GTA6 = {
  id: 'gta6',
  name: 'GTA VI',
  dir: 'gta6',
  tracks: [
    t('Trailers', 'Love Is a Long Road', 'Tom Petty', 'love-is-a-long-road.mp3'),
    t('Trailers', 'Hot Together', 'The Pointer Sisters', 'hot-together.mp3'),
    t('Trailers', 'Everybody Have Fun Tonight', 'Wang Chung', 'everybody-have-fun-tonight.mp3'),
    t('Trailers', "Talkin' to Myself Again", 'Tammy Wynette', 'talkin-to-myself-again.mp3'),
    t('Trailers', 'Child Support', 'Zenglen', 'child-support.mp3'),
    t('Trailers', 'Thunder Island', 'Jay Ferguson', 'thunder-island.mp3'),

    t('Extended Look', 'Pop Bottles', 'Birdman ft. Lil Wayne', 'pop-bottles.mp3'),
    t('Extended Look', 'Pound Town', 'Sexyy Red & Tay Keith', 'pound-town.mp3'),
    t('Extended Look', 'Skrilla', 'Kodak Black', 'skrilla.mp3'),
    t('Extended Look', 'Let Your Love Flow', 'The Bellamy Brothers', 'let-your-love-flow.mp3'),
    t('Extended Look', 'Love Bites', 'Def Leppard', 'love-bites.mp3'),
    t('Extended Look', 'People Are People', 'Depeche Mode', 'people-are-people.mp3'),
    t('Extended Look', "But I Think It's a Dream", 'Captain & Tennille', 'but-i-think-its-a-dream.mp3'),
    t('Extended Look', 'Cars and Girls', 'Prefab Sprout', 'cars-and-girls.mp3'),
    t('Extended Look', 'Off the Grid', '!!! feat. Meah Pace', 'off-the-grid.mp3'),
    t('Extended Look', 'Devil Woman', 'Cliff Richard', 'devil-woman.mp3'),
    t('Extended Look', 'Se Me Nota (Agárrame)', 'Chimbala & Omega', 'se-me-nota.mp3'),
    t('Extended Look', 'Against All Odds (Take a Look at Me Now)', 'Phil Collins', 'against-all-odds.mp3'),
    t('Extended Look', "Mine O' Mine", 'Aluna & Jayda G', 'mine-o-mine.mp3'),
    t('Extended Look', 'Inner Light', 'Elderbrook & Bob Moses', 'inner-light.mp3'),

    t('The Album', "That's It", 'Yung Lean feat. Future & Metro Boomin', 'thats-it.mp3'),
    t('The Album', 'RHYNO', 'Travis Scott', 'rhyno.mp3'),
    t('The Album', 'Sexy Magic', 'CA7RIEL & Paco Amoroso, PinkPantheress, Fred again..', 'sexy-magic.mp3'),
    t('The Album', 'Last Thing You Need', 'Morgan Wallen', 'last-thing-you-need.mp3'),
    t('The Album', 'Macacoa 2000', 'Rauw Alejandro', 'macacoa-2000.mp3'),
    t('The Album', 'Bright Lights, Big City', 'Keith Richards', 'bright-lights-big-city.mp3'),
  ],
};

/** @type {Playlist[]} */
export const PLAYLISTS = [DRIVING, SEASONS, GTA6];

export function findPlaylist(id) {
  for (let i = 0; i < PLAYLISTS.length; i++) {
    if (PLAYLISTS[i].id === id) return PLAYLISTS[i];
  }
  return null;
}
