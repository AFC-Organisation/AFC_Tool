import { useState } from 'react';
import { SelectField } from '@/components/ticketing/SelectField';
import {
  CHANNEL_OPTIONS,
  INSTITUTIONS,
  INSTITUTION_OPTIONS,
  MAX_ANSWER_LENGTH,
  NOT_A_STUDENT,
  OTHER,
  STUDY_YEAR_OPTIONS,
  programSuggestions,
} from '@/lib/audience';

/** Vragen over doelgroep en kanaal; de afdelingen volgen de gekozen instelling. */
export function AudienceFields() {
  const [institution, setInstitution] = useState('');
  const chosen = INSTITUTIONS.find((i) => i.name === institution);
  const isStudent = institution !== NOT_A_STUDENT;
  const suggestions = programSuggestions(institution);

  return (
    <>
      <SelectField
        name="institution"
        label="Onderwijsinstelling"
        options={INSTITUTION_OPTIONS}
        onChange={setInstitution}
        otherPlaceholder="Naam van je instelling"
      />

      {chosen?.units ? (
        // De key wist de vorige keuze wanneer de instelling verandert.
        <SelectField
          key={institution}
          name="faculty"
          label={chosen.unitLabel ?? 'Faculteit'}
          options={[...chosen.units.map((value) => ({ value })), { value: OTHER }]}
          otherPlaceholder={`Naam van je ${(chosen.unitLabel ?? 'Faculteit').toLowerCase()}`}
        />
      ) : null}

      {institution === OTHER ? (
        <div className="field">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="faculty">Faculteit of departement</label>
            <span className="text-xs text-muted">Optioneel</span>
          </div>
          <input id="faculty" name="faculty" maxLength={MAX_ANSWER_LENGTH} />
        </div>
      ) : null}

      <div className="field">
        <label htmlFor="studyProgram">
          {isStudent ? 'Opleiding' : 'Laatste opleiding'} <span className="text-accent">*</span>
        </label>
        <input
          id="studyProgram"
          name="studyProgram"
          required
          maxLength={MAX_ANSWER_LENGTH}
          placeholder="bv. Handelsingenieur"
          list={suggestions.length > 0 ? 'studyProgramSuggestions' : undefined}
        />
        <datalist id="studyProgramSuggestions">
          {suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>

      {isStudent ? (
        <SelectField
          name="studyYear"
          label="Studiejaar"
          options={STUDY_YEAR_OPTIONS}
          otherPlaceholder="Welk studiejaar of niveau?"
        />
      ) : null}

      <SelectField
        name="channel"
        label="Hoe heb je ons event gevonden?"
        options={CHANNEL_OPTIONS}
        otherPlaceholder="Hoe dan wel?"
      />
    </>
  );
}
