// ★ Firebase 설정을 붙여 넣는 곳 ★
// Firebase 콘솔 > 프로젝트 설정 > 내 앱(웹) 에 나오는 firebaseConfig 내용을 그대로 붙여 넣으세요.
// databaseURL 줄이 꼭 있어야 합니다. (Realtime Database를 만든 뒤에 생깁니다)
// 아래가 비어 있으면 '체험 모드'로 실행됩니다. (이 컴퓨터 안에서만 저장)

export const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  databaseURL: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};

// 게임 이름 (화면 위쪽에 표시)
export const GAME_TITLE = '쌓기나무 대전';
