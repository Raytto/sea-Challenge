// Keep archived prototypes out of the picker, the leaderboards and the API.
export const playable=Object.freeze(['galleon','yacht','kayak','speed','panel','surf','swim']);
export const isBoard=id=>id==='surf'||id==='panel';
export const isRider=id=>isBoard(id)||id==='swim';
