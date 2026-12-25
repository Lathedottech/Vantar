import "@aws-amplify/ui-react/styles.css";
import "./styles.css";
import { Amplify } from "aws-amplify";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { readCognitoConfig } from "./config/backend-config.ts";
import { amplifyOutputs } from "./config/load-outputs.ts";

const cognito = readCognitoConfig(amplifyOutputs);

// Only the user pool is configured. There is no identity pool, so the browser never gets AWS credentials.
if (cognito !== null) {
  Amplify.configure({ Auth: { Cognito: { ...cognito, loginWith: { email: true } } } });
}

const root = document.getElementById("root");
if (root === null) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App configured={cognito !== null} />
  </StrictMode>,
);
