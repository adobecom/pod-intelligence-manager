import { RouterProvider } from "react-router-dom";
import { ToastContainer } from "@react-spectrum/s2";
import { router } from "./router";
import { AuthProvider } from "./contexts/AuthContext";
import { OrgProvider } from "./contexts/OrgContext";
import { AuthGate } from "./components/AuthGate";
import { OrgGate } from "./components/OrgGate";

export function App() {
  return (
    <AuthProvider>
      <ToastContainer />
      <AuthGate>
        <OrgProvider>
          <OrgGate>
            <RouterProvider router={router} />
          </OrgGate>
        </OrgProvider>
      </AuthGate>
    </AuthProvider>
  );
}
