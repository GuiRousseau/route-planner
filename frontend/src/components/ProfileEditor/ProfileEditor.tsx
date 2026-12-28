import { useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';

interface ProfileEditorProps {
  name: string;
  pictureUrl: string | null;
  onSave: (profile: { name: string; picture: File | null }) => Promise<void>;
}

export function ProfileEditor({ name, pictureUrl, onSave }: ProfileEditorProps) {
  const [editedName, setEditedName] = useState(name);
  const [picture, setPicture] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const pictureInput = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = editedName.trim();
    if (!trimmedName || saving) return;
    setSaving(true);
    setError(false);
    try {
      await onSave({ name: trimmedName, picture });
      setPicture(null);
      if (pictureInput.current) pictureInput.current.value = '';
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardContent>
        <Typography variant="h5" component="h2" gutterBottom>Profile</Typography>
        <Stack component="form" spacing={2} onSubmit={handleSubmit}>
          {pictureUrl && <img src={pictureUrl} alt="Profile picture" width={96} height={96} />}
          <TextField
            label="Name"
            value={editedName}
            onChange={(event) => setEditedName(event.target.value)}
            required
            disabled={saving}
          />
          <label>
            Profile picture
            <input
              type="file"
              accept="image/*"
              ref={pictureInput}
              disabled={saving}
              onChange={(event) => setPicture(event.target.files?.[0] ?? null)}
            />
          </label>
          {error && <Alert severity="error">Could not save your profile. Please try again.</Alert>}
          <Button type="submit" variant="contained" disabled={saving || !editedName.trim()}>
            {saving ? 'Saving...' : 'Save profile'}
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
