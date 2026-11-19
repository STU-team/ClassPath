const roomsData = require('../../data/rooms');

// 楼层取房间号首位；面板按楼分页，一屏能点完
const FLOORS = [1, 2, 3, 4, 5, 6, 7, 8];
const roomsOfFloor = (floor) => roomsData.ROOM_IDS.filter((id) => id.charAt(0) === String(floor));

Page({
  data: {
    floors: FLOORS,
    floor: 1,
    rooms: roomsOfFloor(1)
  },

  onPickFloor(e) {
    const floor = Number(e.currentTarget.dataset.floor);
    this.setData({ floor, rooms: roomsOfFloor(floor) });
  },

  onPickRoom(e) {
    const room = e.currentTarget.dataset.room;
    wx.navigateTo({ url: '/pages/route/route?room=' + room });
  }
});
