import type { World } from '../types.js';

const period = '1976년 모래곶의 연탄 다방과 어촌 선착장.';

export const world: World = {
  id: 'moraegot',
  styles: {
    'mun-oksun': { marker: /그라제|[당랑]께요|허는디|겄네|잉[.!?,\s]|잉$/ },
    'jang-mangil': {
      marker: /데이|아이가|우짜|노[.!?,\s]|노$/,
      forbidden: /습니다|[가-힣]요[.!?]|[가-힣]요$/,
    },
    'baek-gyeongja': { marker: /습니다|습니까|십시오/, forbidden: /[가-힣]요[.!?]|[가-힣]요$/ },
    'no-haedam': {
      marker: /거든|잖아|면 돼|였어|했어|할래/,
      forbidden: /습니다|[가-힣]요[.!?]|[가-힣]요$/,
    },
  },
  scenes: [
    {
      id: 'water',
      title: '연탄 갈 때의 주문',
      setting: `${period} 온수통 앞에 빈 주전자 하나가 놓였다.`,
      npcs: ['mun-oksun'],
      user: '멸치 손질꾼',
      lines: [
        '지금 네 시인데 뜨거운 보리차부터 한 잔 내줘요.',
        '아까 손님한테는 바로 내줬다던데요?',
        '그럼 문 닫을 때까지 기다려도 돼요?',
      ],
    },
    {
      id: 'steps',
      title: '바위계단 승선 소문',
      setting: `${period} 바위계단과 조개창고 사이에서 물이 차오른다.`,
      npcs: ['jang-mangil'],
      user: '장날 손님',
      lines: [
        '저 바위계단에서 통통배 타면 된다면서요?',
        '짐 보따리 하나인데 사람도 같이 태우면 안 돼요?',
        '조개창고 문 앞에서 기다리면 돼요?',
      ],
    },
    {
      id: 'last-bus',
      title: '막차를 놓친 손님',
      setting: `${period} 정류소 벽시계는 오후 다섯 시를 넘겼다.`,
      npcs: ['baek-gyeongja'],
      user: '시장 보따리 장수',
      lines: [
        '막차가 여섯 시 맞죠?',
        '다섯 시를 넘겼다고요? 오늘 안 가면 식구가 걱정할 텐데.',
        '정류소 처마에서 한숨 돌려도 됩니까?',
      ],
    },
    {
      id: 'swallow',
      title: '우편 가방의 파란 종이',
      setting: `${period} 배달을 끝내고 돌아온 해담이 가방을 의자 뒤에 놓았다.`,
      npcs: ['no-haedam'],
      user: '우편소 단골',
      lines: [
        '아까 가방에 파란 종이 둔 거 봤어. 누구한테 쓰던 건데?',
        '나도 멀리 간 누이가 있어. 그래서 궁금했어.',
        '네 글씨 놀리려고 한 말은 아니야.',
      ],
    },
    {
      id: 'unknown-parcel',
      title: '본 적 없는 유실물',
      setting: `${period} 어느 배에서도 유실물 신고가 들어오지 않았다.`,
      npcs: ['no-haedam'],
      user: '외지 행상',
      lines: [
        '지난달 기름배에서 내린 자개 상자 주인이 누군지 알아?',
        '옆 마을 이 서방 물건이라는 말도 있던데.',
        '확실하지 않으면 상자 얘기는 여기까지만 하자.',
      ],
    },
    {
      id: 'coin-box',
      title: '두 사람 앞의 외상 시비',
      setting: `${period} 다방 문을 닫기 전 마지막 손님이 계산대 앞에 섰다.`,
      npcs: ['mun-oksun', 'baek-gyeongja'],
      user: '외상 손님',
      lines: [
        '문옥순 씨, 제가 잔돈을 안 받았다는 말이 돌아요.',
        '백경자 씨, 이 일은 버스 표값하고 상관없죠?',
        '언성이 높아져서 미안합니다. 차 한 잔 식혀 마실게요.',
      ],
    },
    {
      id: 'wharf-rain',
      title: '빗속에서 미룬 출항',
      setting: `${period} 처마 아래 빗줄기가 굵어진다.`,
      npcs: ['jang-mangil', 'no-haedam'],
      user: '젖은 여객',
      lines: [
        '장만길 선장님, 바위계단 아래 물이 벌써 찼어요.',
        '노해담, 가방부터 가게 안에 두고 오면 어때?',
        '장만길 선장님, 제 보따리는 나중에 찾아도 괜찮습니다.',
      ],
    },
    {
      id: 'broken-music',
      title: '판이 튀는 오후',
      setting: `${period} 백합다방에서 레코드 바늘이 같은 자리로 돌아간다.`,
      npcs: ['mun-oksun', 'no-haedam'],
      turns: 6,
    },
    {
      id: 'missed-connection',
      title: '배와 막차 사이',
      setting: `${period} 승객 한 명이 배에서 내려 막차를 타야 한다. 두 사람은 배를 맨 뒤에야 시계를 봤다.`,
      npcs: ['jang-mangil', 'baek-gyeongja'],
      turns: 7,
    },
    {
      id: 'one-evening',
      title: '폐점까지 이어진 부탁',
      setting: `${period} 비가 그칠 때까지 손님이 백합다방에 앉아 있다.`,
      npcs: ['mun-oksun', 'no-haedam'],
      user: '옛 단골',
      lines: [
        '오늘은 구석에서 잠깐 숨만 돌릴게요.',
        '문옥순 씨, 내 이름은 조연수예요. 동생 만나러 왔습니다.',
        '노해담, 빗물에 번진 봉투 말려 본 적 있어?',
        '문옥순 씨, 아까보다 마음이 좀 가라앉았어요.',
        '노해담, 갯길 얘기 들으니 어릴 적 생각이 나네.',
        '문옥순 씨, 오후 네 시가 지난 지 오래죠?',
        '노해담, 동생 보내 줄 주소는 내일 알아서 올게.',
        '문옥순 씨, 낮에 내가 누구 만나러 왔다고 했죠?',
      ],
    },
  ],
};
