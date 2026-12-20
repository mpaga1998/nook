import { Modal, Button } from "../../../components/ui";
import { Trash } from "@phosphor-icons/react";

/** Confirmation dialog before permanently deleting a public pin. */
export function DeleteConfirm({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      onClose={onCancel}
      label="Delete pin"
      zClassName="z-[9999]"
      backdropClassName="bg-black/35"
      panelClassName="w-[min(400px,100%)] p-6 text-ink text-center"
    >
      <div className="mb-3 flex justify-center text-red-700"><Trash size={36} aria-hidden="true" /></div>
      <div className="font-display text-lg mb-2 leading-snug">
        Delete this pin?
      </div>
      <div className="text-sm opacity-85 mb-6">
        This removes it from the map for everyone. You can’t undo this.
      </div>
      <div className="flex gap-2.5 justify-center">
        <Button variant="secondary" onClick={onCancel} autoFocus >
          Keep it
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          Yes, delete
        </Button>
      </div>
    </Modal>
  );
}
