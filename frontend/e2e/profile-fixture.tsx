import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ProfileEditor } from '../src/components/ProfileEditor/ProfileEditor';

function Fixture() {
  const [saved, setSaved] = useState('');
  const [fail, setFail] = useState(false);

  return (
    <>
      <label>
        <input type="checkbox" checked={fail} onChange={(event) => setFail(event.target.checked)} />
        Simulate save failure
      </label>
      <ProfileEditor
        name="Alex"
        pictureUrl={null}
        onSave={async ({ name, picture }) => {
          if (fail) throw new Error('Simulated failure');
          setSaved(`${name}; ${picture ? `${picture.name} (${picture.size} bytes)` : 'no picture'}`);
        }}
      />
      <output aria-label="Saved profile">{saved}</output>
    </>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Fixture root not found');
createRoot(root).render(<Fixture />);
