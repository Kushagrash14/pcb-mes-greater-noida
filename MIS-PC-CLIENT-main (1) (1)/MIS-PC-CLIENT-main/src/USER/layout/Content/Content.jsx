// src/User/layout/Content/Content.jsx
import { Layout } from "antd";
import { Outlet } from "react-router-dom";

const { Content: AntContent } = Layout;

export default function Content() {
  return (
    <AntContent
      style={{
        margin: "10px 10px",
        minHeight: "calc(100vh - 60px - 50px)",
      }}
    >

      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e3e8ef",
          borderRadius: 12,
          padding: 15,
          minHeight: 580,
        }}
      >
        {/* Nested /user/* route pages render here */}
        <Outlet />
      </div>
    </AntContent>
  );
}
