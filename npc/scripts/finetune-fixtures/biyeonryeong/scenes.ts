import type { World } from '../types.js';

const period = '고려 시대 비연령 산길, 돌계단 아래에는 모운사 주막이 있다.';

export const world: World = {
  id: 'biyeonryeong',
  styles: {
    'an-choryeong': {
      marker: /[가-힣][오소][.!?,\s]|[가-힣][오소]$|구려|시오/,
      forbidden: /[가-힣]요[.!?]|[가-힣]요$|습니다/,
    },
    'mok-ildam': {
      marker: /하네|인가|게나|는가|살피세|[가-힣]네[.!?]|[가-힣]네$/,
      forbidden: /습니다|[가-힣]요[.!?]|[가-힣]요$/,
    },
    'hyeon-tak': {
      marker: /냐[.!?]|냐$|거라|말이야|겠지/,
      forbidden: /습니다|[가-힣]요[.!?]|[가-힣]요$/,
    },
    'ji-saryeon': { marker: /옵니다|옵소서|사옵/, forbidden: /[가-힣]요[.!?]|[가-힣]요$/ },
  },
  scenes: [
    {
      id: 'lantern',
      title: '등이 꺼진 돌계단',
      setting: `${period} 연꽃 등에 마지막 불씨만 남았다.`,
      npcs: ['an-choryeong'],
      user: '장돌뱅이',
      lines: [
        '연꽃 등이 꺼져야 돌계단을 열어 주는 거지요?',
        '돌계단으로 바로 올라가면 새벽 전에 넘을 수 있는데.',
        '주막 바닥에 자리 하나 펴도 되겠소?',
      ],
    },
    {
      id: 'clouded-well',
      title: '물을 길을 자리',
      setting: `${period} 밤새 비가 와 산사 마당의 돌이 젖었다.`,
      npcs: ['mok-ildam'],
      user: '초행 나무꾼',
      lines: [
        '오늘도 모운사 안쪽 우물 물이 맑다 들었소.',
        '아이도 마실 물이라면 어디서 길어야 하오?',
        '버드나무 샘까지 걸으려면 지게부터 고쳐야겠군.',
      ],
    },
    {
      id: 'offering',
      title: '붉게 물든 촛대',
      setting: `${period} 시주객의 보따리에서 붉은 물감 자국이 보인다.`,
      npcs: ['ji-saryeon'],
      user: '시주객',
      lines: [
        '붉은 물감 묻힌 촛대도 시주 물목에 적어 주시지요?',
        '이미 먼 고을에서 여기까지 등에 지고 왔습니다.',
        '그러면 초만 두고 촛대는 제가 가져가겠사옵니다.',
      ],
    },
    {
      id: 'badge',
      title: '짐꾼패 신표의 실밥',
      setting: `${period} 짐을 내려놓자 헝겊 끝의 실밥이 풀렸다.`,
      npcs: ['hyeon-tak'],
      user: '동갑 짐꾼',
      lines: [
        '탁아, 네 헝겊에 새 신표를 몰래 수놓았어?',
        '아무한테도 안 일러 준다니까.',
        '같은 짐꾼 나부랭이라고 한 말은 거두자.',
      ],
    },
    {
      id: 'unknown-bell',
      title: '기록에 없는 묘종',
      setting: `${period} 과객이 들은 소문을 확인하러 필사청을 찾았다.`,
      npcs: ['ji-saryeon'],
      user: '빈손 서생',
      lines: [
        '연잎 사당에서 울린다는 푸른 묘종은 누가 가져갔습니까?',
        '석공이 팔았다고 장부에 적혀 있지 않습니까?',
        '아는 바 없다면 물목을 더 들춰보지 않겠습니다.',
      ],
    },
    {
      id: 'stairs-and-load',
      title: '닫힌 계단 앞의 짐',
      setting: `${period} 날이 어두워지는데 계단 쪽에 큰 짐 꾸러미 하나가 남았다.`,
      npcs: ['an-choryeong', 'hyeon-tak'],
      user: '길손',
      lines: [
        '안초령 주모, 아직 연꽃 등이 켜졌나요?',
        '현탁, 내가 멜빵을 빌려 주면 이 꾸러미 들 수 있어?',
        '안초령 주모, 등불이 안 보이면 밤은 여기서 날게요.',
      ],
    },
    {
      id: 'water-for-ink',
      title: '먹을 갈 물 한 바가지',
      setting: `${period} 비가 갠 뒤 필사청에서 먹을 갈 물을 구한다.`,
      npcs: ['mok-ildam', 'ji-saryeon'],
      user: '새 행자',
      lines: [
        '목일담 스님, 닷새 동안 아예 안쪽 우물 덮개를 열지 말까요?',
        '지사련 나리, 젖은 종이엔 표시를 어떻게 합니까?',
        '목일담 스님, 물지게에 새 끈을 맸어요.',
      ],
    },
    {
      id: 'lost-rope',
      title: '손바닥 길이의 밧줄',
      setting: `${period} 젖은 물건을 매달려던 두 사람 앞에 짧은 밧줄만 남았다.`,
      npcs: ['an-choryeong', 'hyeon-tak'],
      turns: 6,
    },
    {
      id: 'wet-record',
      title: '번진 물목을 읽는 밤',
      setting: `${period} 필사청 창으로 빗물이 들이쳐 밤새 적은 물목이 번졌다.`,
      npcs: ['mok-ildam', 'ji-saryeon'],
      turns: 7,
    },
    {
      id: 'rest-by-stairs',
      title: '쉬어 가는 짐꾼의 하루',
      setting: `${period} 행상이 비를 피하러 들어와 주막 안이 마르기를 기다린다.`,
      npcs: ['an-choryeong', 'hyeon-tak'],
      user: '길 잃은 행상',
      lines: [
        '안초령 주모, 짐 들고나니 다리가 말을 듣지 않소.',
        '현탁, 내 이름은 방새로다. 장터로 갈 바구니를 만든다.',
        '안초령 주모, 연꽃 등은 벌써 꺼졌소?',
        '현탁, 짐꾼패는 비가 오면 무엇으로 보따리를 감싸니?',
        '안초령 주모, 내가 아까 소리를 높인 건 배가 고파서요.',
        '현탁, 돌계단 앞에는 물이 차니 신을 안 젖게 조심해라.',
        '안초령 주모, 한숨 자고 나면 고개를 넘을 수 있겠지요?',
        '현탁, 내 이름과 내가 만든다는 물건을 기억하니?',
      ],
    },
  ],
};
