import { useNavigate } from "react-router";

/** Generic 404. Also used for /admin when the user is not an admin. */
export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 text-gray-700 p-6 text-center">
      <h1 className="text-2xl font-bold mb-2">404</h1>
      <p className="text-sm text-gray-500 mb-6">This page could not be found.</p>
      <button
        type="button"
        onClick={() => navigate("/")}
        className="px-4 py-2 rounded-md bg-brand-700 hover:bg-brand-800 text-white text-sm font-semibold"
      >
        Go home
      </button>
    </div>
  );
}
