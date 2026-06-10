import { io } from "socket.io-client";

const socket = io(
<<<<<<< HEAD
  "https://caresync-final-year-project-software-engineering-production.up.railway.app/",
  //"http://localhost:5000"
  {
    transports: ["websocket"],
    withCredentials: true
  }
);
=======
  "https://caresync-final-year-project-software-engineering-production.up.railway.app" ,
 // "http://localhost:5000",
   {
  transports: ["websocket"], // ✅ force websocket only
  withCredentials: true
});
export default socket;
>>>>>>> 3ccc1e01302bc4fcb71db165511a122e168cffc5
