import { io } from "socket.io-client";

const socket = io(
  "https://caresync-final-year-project-software-engineering-production.up.railway.app/",
  //"http://localhost:5000"
  {
    transports: ["websocket"],
    withCredentials: true
  }
);

export default socket;