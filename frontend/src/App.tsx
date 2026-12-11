import { DesignSystemShowcase } from "./design-system/DesignSystemShowcase";
import { VisitApp } from "./visit/VisitApp";

/** #/visit -> site visit flow (needs the API: uvicorn copilot.api.app:app --port 8000); default -> design system showcase */
export function App() {
  return location.hash.startsWith("#/visit") ? <VisitApp /> : <DesignSystemShowcase />;
}

export default App;
