import { Activity, type ReactNode } from "react";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { KeyboardScope } from "./KeyboardScope.tsx";

interface TabPanelProps {
  name: string;
  visible: boolean;
  /** Keep DOM and callback refs mounted for viewers that manage their own state. */
  keepDom?: boolean;
  children: ReactNode;
}

export function TabPanel({ name, visible, keepDom, children }: TabPanelProps) {
  const content = <KeyboardScope name={name} active={visible}><ErrorBoundary name={name}>{children}</ErrorBoundary></KeyboardScope>;
  return keepDom
    ? <section hidden={!visible}>{content}</section>
    : <Activity mode={visible ? "visible" : "hidden"}>{content}</Activity>;
}
