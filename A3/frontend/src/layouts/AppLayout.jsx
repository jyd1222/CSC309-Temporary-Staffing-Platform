import { Outlet } from "react-router-dom";
import Navbar from "../components/Navbar";

const mainStyle = {
  maxWidth: "1100px",
  margin: "0 auto",
  padding: "1.5rem 1rem 3rem",
};

export default function AppLayout() {
  /*
   * This layout is the shared shell for the entire frontend.
   * Keeping the navbar and the main content container here gives us
   * one stable place to add future cross-cutting UI such as banners,
   * toast notifications, loading indicators, or a websocket status bar.
   */
  return (
    <>
      <Navbar />
      <main style={mainStyle}>
        <Outlet />
      </main>
    </>
  );
}
