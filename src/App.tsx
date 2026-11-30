import { AppLayout } from "./app/AppLayout";
import { AppRoutes } from "./app/AppRoutes";
import { useApplicationState } from "./app/use-application-state";
import { useHashNavigation } from "./app/use-hash-navigation";

/** Compose the live-only application; feature state and Toyota integration belong to their owning modules. */
export default function App() {
  const state = useApplicationState();
  const navigation = useHashNavigation();
  return (
    <AppLayout state={state} navigation={navigation}>
      <AppRoutes
        state={state}
        page={navigation.page}
        onNavigate={navigation.go}
      />
    </AppLayout>
  );
}
