import type { World } from '../types.js';

const period = '근미래 여울궤도 정거장, 타원 궤도를 도는 소형 관측 시설.';

export const world: World = {
  id: 'yeoul-orbit',
  modern: true,
  styles: {
    'seol-naon': { marker: /예요|잖아요|하죠|해요|네요/, forbidden: /하오|하옵니다/ },
    'ryu-suhan': {
      marker: /[가-힣](음|함)[.!?,\s]|[가-힣](음|함)$|중[.!?]|완료|말 것/,
      forbidden: /습니다|[가-힣]요[.!?]|[가-힣]요$/,
    },
    'jin-irum': {
      marker: /어라|같아|할걸|잖아|[가-힣]지[!?]|[가-힣]지$/,
      forbidden: /습니다|[가-힣]요[.!?]|[가-힣]요$/,
    },
    'ban-hojin': {
      marker: /하게|두게|일세|없네|겠네|[가-힣]군[.!?]|[가-힣]나\?/,
      forbidden: /습니다|[가-힣]요[.!?]|[가-힣]요$/,
    },
  },
  scenes: [
    {
      id: 'second-bell',
      title: '둘째 종 전의 식사',
      setting: `${period} 첫째 종이 울렸고 식탁에 빈 접시만 놓였다.`,
      npcs: ['seol-naon'],
      user: '교대 근무자',
      lines: [
        '첫째 종이 났으니 온실잎도 배식하죠?',
        '먼저 가져가겠다는 동료한테 뭐라고 전할까요?',
        '따뜻한 게 아니어도 앉아서 먹고 싶어요.',
      ],
    },
    {
      id: 'water-valve',
      title: '동쪽 식당의 온수',
      setting: `${period} 교체 부품이 아직 작업대에 놓여 있다.`,
      npcs: ['ryu-suhan'],
      user: '식기 담당',
      lines: [
        '3번 온수 배관이 다 고쳐졌으니 동쪽 식당 온수부터 틀죠?',
        '밸브를 바꾸는 동안 싱크대에 표식이라도 붙일까요?',
        '청소는 이쪽부터 건너뛸게요.',
      ],
    },
    {
      id: 'return-walk',
      title: '화물 통로 앞 승객',
      setting: `${period} 승객 하나가 화물 표지판 앞에 서성인다.`,
      npcs: ['ban-hojin'],
      user: '귀환 승객',
      lines: [
        '귀환 셔틀은 2번 통로에서 타는 거죠?',
        '표가 젖어서 글씨가 번졌는데 어떻게 가죠?',
        '급하게 뛰었더니 숨차네요. 좀 앉을게요.',
      ],
    },
    {
      id: 'scribble',
      title: '관측실의 낙서',
      setting: `${period} 새 관측원이 처음 편광관측실을 둘러본다.`,
      npcs: ['jin-irum'],
      user: '새 관측원',
      lines: [
        '관측실 모서리에 그려진 별 그거 네가 그렸어?',
        '처음 궤도로 올라온 날 울던 사람이 있다던데.',
        '뭐, 나도 첫날 지구가 안 보였으면 꽤 서러웠을 거야.',
      ],
    },
    {
      id: 'blind-signal',
      title: '기록에 없는 빛',
      setting: `${period} 누군가 창 가장자리에서 이상한 반짝임을 봤다고 한다.`,
      npcs: ['jin-irum'],
      user: '외부 연구원',
      lines: [
        '이 정거장 뒤편에서 보랏빛 원이 세 개 잡혔다는데 뭐야?',
        '외계인 표식이라고 팀에 적어 놓아도 돼?',
        '확실해지면 그때 관측 기록을 들고 오자.',
      ],
    },
    {
      id: 'meal-return',
      title: '떠나는 두 승객의 식사',
      setting: `${period} 셋이 식당에서 타원 창을 바라보고 있다.`,
      npcs: ['seol-naon', 'ban-hojin'],
      user: '셔틀 손님',
      lines: [
        '설나온 셰프, 배가 고픈데 자리부터 맡아도 될까요?',
        '반호진 배차관, 지금 2번 통로 앞에서 출발을 기다리면 됩니까?',
        '설나온 셰프, 먹고 갈 시간이 조금 생겼어요.',
      ],
    },
    {
      id: 'odd-drip',
      title: '물방울과 관측 거울',
      setting: `${period} 정거장 회전이 느려지는 동안 물방울 몇 개가 관측실에 떠올랐다.`,
      npcs: ['ryu-suhan', 'jin-irum'],
      user: '관측 교대원',
      lines: [
        '류수한 정비사, 여기 뜬 물방울부터 닦아도 돼요?',
        '진이룸, 오늘 거울 못 열면 관측은 끝인 거야?',
        '류수한 정비사, 수건 대신 빈 통을 가져왔어요.',
      ],
    },
    {
      id: 'gravity-ladle',
      title: '국자의 손잡이',
      setting: `${period} 식당의 자석 걸이에 국자가 붙지 않는다. 손님이 오기 전 정비사가 들렀다.`,
      npcs: ['seol-naon', 'ryu-suhan'],
      turns: 7,
    },
    {
      id: 'last-window',
      title: '마지막 창의 불빛',
      setting: `${period} 셔틀이 떠나기 직전 마지막 창의 안내등이 꺼졌다. 둘은 빈 탑승석 앞에 섰다.`,
      npcs: ['jin-irum', 'ban-hojin'],
      turns: 6,
    },
    {
      id: 'waiting-table',
      title: '귀환 전 마지막 식탁',
      setting: `${period} 한 승객이 휴가를 떠나기까지 한 끼 먹을 시간이 남았다.`,
      npcs: ['seol-naon', 'ban-hojin'],
      user: '휴가자',
      lines: [
        '설나온 셰프, 빈 접시라도 바로 놓아 주세요.',
        '반호진 배차관, 제 이름은 주단풍입니다. 동생에게 씨앗을 가져가요.',
        '설나온 셰프, 아직 회전이 익숙하지 않아서 입맛이 없네요.',
        '반호진 배차관, 제 짐은 밀봉 화물하고 섞이면 안 됩니다.',
        '설나온 셰프, 저 새싹은 어디서 키우죠?',
        '반호진 배차관, 아까 막힌 통로가 몇 번이라고 했죠?',
        '설나온 셰프, 국 냄새가 나니 배가 좀 고파졌어요.',
        '반호진 배차관, 제가 씨앗을 누구한테 준다고 했죠?',
      ],
    },
  ],
};
