// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomJsonModal } from "./CustomJsonModal";

const SAMPLE_TEMPLATE = {
  id: "custom-rack-thermal-demo",
  title: "Custom Rack Thermal Check",
  events: [],
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).endsWith("/template")) {
        return new Response(JSON.stringify(SAMPLE_TEMPLATE), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ detail: "Unexpected call" }), { status: 400 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CustomJsonModal", () => {
  it("shows a clear validation error when malformed JSON is submitted", async () => {
    const user = userEvent.setup();
    const onLoad = vi.fn().mockResolvedValue(undefined);

    render(<CustomJsonModal onClose={vi.fn()} onLoadIntoWorkbench={onLoad} />);

    const textarea = await screen.findByLabelText(/Custom scenario JSON payload/i);
    await user.clear(textarea);
    await user.type(textarea, "{{not valid json");
    await user.click(screen.getByRole("button", { name: /Open in workbench/i }));

    expect(await screen.findByText(/Invalid JSON syntax/i)).toBeInTheDocument();
    expect(onLoad).not.toHaveBeenCalled();
  });

  it("loads valid custom JSON into the full workbench and closes the modal", async () => {
    const user = userEvent.setup();
    const onLoad = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(<CustomJsonModal onClose={onClose} onLoadIntoWorkbench={onLoad} />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Custom scenario JSON payload/i)).toHaveValue(
        JSON.stringify(SAMPLE_TEMPLATE, null, 2),
      );
    });

    await user.click(screen.getByRole("button", { name: /Open in workbench/i }));

    await waitFor(() => {
      expect(onLoad).toHaveBeenCalledWith(SAMPLE_TEMPLATE);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
