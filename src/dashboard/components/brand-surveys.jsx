import { readDashboard } from "../lib/page-data.js";
// Surveys for the logged-in FridgeChannel Admin.
// DTC points and the most one card can earn are set on that survey.
// Results are totals. The page does not list answers for one card.
const { useState: useStateBrandSurveys, useEffect: useEffectBrandSurveys } = React;

function surveyLocalInput(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function surveyWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "—";
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function surveyAudienceSummary(rule) {
  if (rule?.kind === "batch") return `Batch ${rule.boxId}`;
  if (rule?.kind === "dimension") return `${rule.dimensionKey} = ${rule.value}`;
  return "";
}

function emptySurveyQuestion() {
  return { id: "", prompt: "", optionsText: "" };
}

function BrandSurveysPage({ channel = "dtc" }) {
  const [data, setData] = useStateBrandSurveys(null);
  const [loading, setLoading] = useStateBrandSurveys(true);
  const [error, setError] = useStateBrandSurveys("");
  const [surveyPoints, setSurveyPoints] = useStateBrandSurveys("");
  const [surveyMax, setSurveyMax] = useStateBrandSurveys("");
  const [repeatDays, setRepeatDays] = useStateBrandSurveys("0");
  const [title, setTitle] = useStateBrandSurveys("");
  const [startsAt, setStartsAt] = useStateBrandSurveys("");
  const [endsAt, setEndsAt] = useStateBrandSurveys("");
  const [batchIds, setBatchIds] = useStateBrandSurveys([]);
  const [dimensionValues, setDimensionValues] = useStateBrandSurveys({});
  const [questions, setQuestions] = useStateBrandSurveys([emptySurveyQuestion()]);
  const [editingId, setEditingId] = useStateBrandSurveys("");
  const [composing, setComposing] = useStateBrandSurveys(false);
  const [saving, setSaving] = useStateBrandSurveys(false);
  const [formError, setFormError] = useStateBrandSurveys("");

  useEffectBrandSurveys(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    readDashboard(`/api/admin/surveys?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load surveys");
        return body;
      })
      .then((body) => {
        if (cancelled) return;
        setData(body);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load surveys");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel]);

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const batches = data?.batches || [];
  const dimensions = data?.dimensions || [];
  const surveys = data?.surveys || [];

  const resetForm = () => {
    setEditingId("");
    setComposing(false);
    setTitle("");
    setStartsAt("");
    setEndsAt("");
    setBatchIds([]);
    setDimensionValues({});
    setQuestions([emptySurveyQuestion()]);
    setSurveyPoints("");
    setSurveyMax("");
    setRepeatDays("0");
    setFormError("");
  };

  const startNewSurvey = () => {
    setEditingId("");
    setTitle("");
    setStartsAt("");
    setEndsAt("");
    setBatchIds([]);
    setDimensionValues({});
    setQuestions([emptySurveyQuestion()]);
    setSurveyPoints("");
    setSurveyMax("");
    setRepeatDays("0");
    setFormError("");
    setComposing(true);
  };

  const editSurvey = (survey) => {
    const values = {};
    for (const rule of survey.audience || []) {
      if (rule.kind === "dimension" && rule.dimensionKey) values[rule.dimensionKey] = rule.value || "";
    }
    setEditingId(survey.id);
    setTitle(survey.title || "");
    setStartsAt(surveyLocalInput(survey.startsAt));
    setEndsAt(surveyLocalInput(survey.endsAt));
    setBatchIds((survey.audience || []).filter((rule) => rule.kind === "batch").map((rule) => rule.boxId));
    setDimensionValues(values);
    setQuestions((survey.questions || []).map((question) => ({
      id: question.id,
      prompt: question.prompt || "",
      optionsText: (question.options || []).join("\n"),
    })));
    setSurveyPoints(survey.points == null ? "" : String(survey.points));
    setSurveyMax(survey.maxPoints == null ? "" : String(survey.maxPoints));
    setRepeatDays(survey.repeatDays == null ? "0" : String(survey.repeatDays));
    setFormError("");
    setComposing(true);
  };

  const wholeOrEmpty = (raw, message) => {
    if (String(raw).trim() === "") return null;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0) {
      setFormError(message);
      return undefined;
    }
    return value;
  };

  const saveSurveyForm = async (event) => {
    event.preventDefault();
    setFormError("");
    const starts = new Date(startsAt);
    const ends = new Date(endsAt);
    if (!title.trim() || Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime())) {
      setFormError("Enter a title, a start, and an end.");
      return;
    }
    const audience = [
      ...batchIds.map((boxId) => ({ kind: "batch", boxId })),
      ...Object.entries(dimensionValues)
        .filter(([, value]) => String(value || "").trim())
        .map(([dimensionKey, value]) => ({ kind: "dimension", dimensionKey, value: String(value).trim() })),
    ];
    if (audience.length === 0) {
      setFormError("Choose a batch or enter a dimension value.");
      return;
    }
    const parsedQuestions = questions.map((question) => ({
      id: question.id || undefined,
      prompt: question.prompt.trim(),
      required: true,
      options: question.optionsText.split("\n").map((line) => line.trim()).filter(Boolean),
    }));
    if (parsedQuestions.some((question) => !question.prompt || question.options.length < 2)) {
      setFormError("Each question needs a prompt and at least two options.");
      return;
    }
    const days = wholeOrEmpty(repeatDays, "Enter the days before this card can answer again as a whole number, 0 or more.");
    if (days === undefined) return;
    setSaving(true);
    try {
      const payload = {
        channel,
        title: title.trim(),
        startsAt: starts.toISOString(),
        endsAt: ends.toISOString(),
        audience,
        questions: parsedQuestions,
        repeatDays: days ?? 0,
      };
      if (channel !== "amazon") {
        const points = wholeOrEmpty(surveyPoints, "Enter points as a whole number, 0 or more.");
        const maxPoints = wholeOrEmpty(surveyMax, "Enter the most one card can earn as a whole number, 0 or more.");
        if (points === undefined || maxPoints === undefined) return;
        payload.points = points;
        payload.maxPoints = maxPoints;
      }
      if (editingId) payload.id = editingId;
      const res = await readDashboard("/api/admin/surveys", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save the survey");
      setData(body);
      resetForm();
    } catch (err) {
      setFormError(err.message || "Could not save the survey");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Survey Content"
          desc={`What you do here: create ${channelLabel} surveys for matching cards, then review totals. Individual card answers are not shown.`}
          action={!loading && data && !composing ? (
            <button type="button" className="btn accent" data-new-survey="" onClick={startNewSurvey}>
              New survey
            </button>
          ) : null}
        >
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {formError && <p role="alert">{formError}</p>}

          {!loading && !error && data && (
            <section className="brand-task-panel" data-survey-list="">
              <header className="brand-task-panel-head">
                <div>
                  <h3>Your surveys</h3>
                  <p className="brand-campaign-note">Open a survey to edit it. Totals appear on each card.</p>
                </div>
              </header>
              {surveys.length === 0 && !composing && (
                <div className="brand-empty-state" data-survey-empty="">
                  <p>No surveys for {channelLabel} yet.</p>
                  <button type="button" className="btn accent" onClick={startNewSurvey}>
                    Create your first survey
                  </button>
                </div>
              )}
              {surveys.length > 0 && (
                <div className="brand-insert-list" role="list">
                  {surveys.map((survey) => (
                    <article
                      key={survey.id}
                      className="brand-list-card is-static"
                      role="listitem"
                      data-survey-id={survey.id}
                      data-survey-channel={survey.channel}
                    >
                      <header className="brand-list-card-head">
                        <h3 className="brand-list-card-title">{survey.title}</h3>
                        <button type="button" className="btn" onClick={() => editSurvey(survey)}>Edit</button>
                      </header>
                      <dl className="brand-list-card-facts">
                        <div>
                          <dt>Window</dt>
                          <dd>{surveyWhen(survey.startsAt)} – {surveyWhen(survey.endsAt)}</dd>
                        </div>
                        <div>
                          <dt>Audience</dt>
                          <dd>
                            {[...new Set((survey.audience || []).map(surveyAudienceSummary).filter(Boolean))].join(" · ") || "No audience"}
                          </dd>
                        </div>
                        <div>
                          <dt>Completed</dt>
                          <dd data-survey-filled={survey.summary?.filled ?? 0}>{survey.summary?.filled ?? 0}</dd>
                        </div>
                        <div>
                          <dt>Questions</dt>
                          <dd>{(survey.summary?.questions || survey.questions || []).length}</dd>
                        </div>
                        {channel !== "amazon" && (
                          <div>
                            <dt>Points</dt>
                            <dd data-survey-card-points={survey.points ?? ""}>
                              {survey.points == null ? "Not set" : survey.points}
                              {survey.maxPoints == null ? "" : ` · up to ${survey.maxPoints}`}
                            </dd>
                          </div>
                        )}
                      </dl>
                      <p className="brand-campaign-note">Individual card answers are not shown.</p>
                      {(survey.summary?.questions || []).map((question) => (
                        <div key={question.id}>
                          <h4>{question.prompt}</h4>
                          <ul className="brand-campaign-blocks">
                            {(question.options || []).map((option) => (
                              <li key={`${question.id}-${option.answer}`}>
                                <span>{option.answer}</span>
                                <span data-option-count={option.count}>{option.count}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {!loading && !error && data && composing && (
            <section className="brand-task-panel is-active" data-survey-compose="">
              <header className="brand-task-panel-head">
                <div>
                  <h3>{editingId ? "Edit survey" : "New survey"}</h3>
                  <p className="brand-campaign-note">
                    Fill this survey, then save. Points belong to this survey. Audience works like a campaign: every selected batch and every dimension value must match.
                  </p>
                </div>
                <button type="button" className="btn" onClick={resetForm}>Cancel</button>
              </header>
              <form className="brand-campaign-form" onSubmit={saveSurveyForm}>
                <fieldset className="brand-form-step">
                  <legend>1. Title and window</legend>
                  <label className="cfg-field">
                    <span className="cfg-label">Title</span>
                    <input className="cfg-input" data-survey-title value={title} onChange={(event) => setTitle(event.target.value)} />
                  </label>
                  <div className="brand-campaign-times">
                    <label className="cfg-field">
                      <span className="cfg-label">Starts</span>
                      <input className="cfg-input" type="datetime-local" data-survey-starts value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
                    </label>
                    <label className="cfg-field">
                      <span className="cfg-label">Ends</span>
                      <input className="cfg-input" type="datetime-local" data-survey-ends value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
                    </label>
                    <label className="cfg-field">
                      <span className="cfg-label">Days before the same card can answer again</span>
                      <input className="cfg-input" inputMode="numeric" data-survey-repeat-days value={repeatDays} onChange={(event) => setRepeatDays(event.target.value)} />
                    </label>
                  </div>
                </fieldset>
                <fieldset className="brand-form-step brand-campaign-audience">
                  <legend>2. Who can answer</legend>
                  <p className="brand-campaign-note">Leave batches and dimensions empty to allow any card on this channel during the window.</p>
                  {batches.length === 0 && <p>No batches on this channel.</p>}
                  <div className="brand-campaign-checks">
                    {batches.map((box) => (
                      <label key={box.id} className="brand-campaign-check">
                        <input
                          type="checkbox"
                          data-audience-batch={box.id}
                          checked={batchIds.includes(box.id)}
                          onChange={(event) => {
                            setBatchIds((current) => (
                              event.target.checked
                                ? (current.includes(box.id) ? current : [...current, box.id])
                                : current.filter((item) => item !== box.id)
                            ));
                          }}
                        />
                        <span>Batch {box.id}</span>
                      </label>
                    ))}
                  </div>
                  {dimensions.map((dimension) => (
                    <label key={dimension.key} className="cfg-field">
                      <span className="cfg-label">{dimension.label || dimension.key}</span>
                      <input
                        className="cfg-input"
                        data-audience-dimension={dimension.key}
                        value={dimensionValues[dimension.key] || ""}
                        placeholder="Value"
                        onChange={(event) => {
                          const next = event.target.value;
                          setDimensionValues((current) => ({ ...current, [dimension.key]: next }));
                        }}
                      />
                    </label>
                  ))}
                </fieldset>
                <fieldset className="brand-form-step">
                  <legend>3. Questions</legend>
                  {questions.map((question, index) => (
                    <fieldset key={`${editingId}-${index}`} className="brand-campaign-audience">
                      <legend>Question {index + 1}</legend>
                      <label className="cfg-field">
                        <span className="cfg-label">Prompt</span>
                        <input
                          className="cfg-input"
                          data-question-prompt
                          value={question.prompt}
                          onChange={(event) => {
                            const next = event.target.value;
                            setQuestions((current) => current.map((item, itemIndex) => (
                              itemIndex === index ? { ...item, prompt: next } : item
                            )));
                          }}
                        />
                      </label>
                      <label className="cfg-field">
                        <span className="cfg-label">Options</span>
                        <textarea
                          className="cfg-input"
                          rows={3}
                          data-question-options
                          value={question.optionsText}
                          placeholder="One option per line"
                          onChange={(event) => {
                            const next = event.target.value;
                            setQuestions((current) => current.map((item, itemIndex) => (
                              itemIndex === index ? { ...item, optionsText: next } : item
                            )));
                          }}
                        />
                      </label>
                      {questions.length > 1 && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setQuestions((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        >
                          Remove question
                        </button>
                      )}
                    </fieldset>
                  ))}
                  <button type="button" className="btn" onClick={() => setQuestions((current) => [...current, emptySurveyQuestion()])}>
                    Add question
                  </button>
                </fieldset>
                {channel !== "amazon" && (
                  <fieldset className="brand-form-step">
                    <legend>4. Points</legend>
                    <p className="brand-campaign-note">These points belong to this survey. Leave both empty to save the survey without a reward.</p>
                    <div className="brand-campaign-times">
                      <label className="cfg-field">
                        <span className="cfg-label">Points</span>
                        <input
                          className="cfg-input"
                          inputMode="numeric"
                          data-survey-points
                          value={surveyPoints}
                          onChange={(event) => setSurveyPoints(event.target.value)}
                        />
                      </label>
                      <label className="cfg-field">
                        <span className="cfg-label">Most one card can earn</span>
                        <input
                          className="cfg-input"
                          inputMode="numeric"
                          data-survey-max-points
                          value={surveyMax}
                          onChange={(event) => setSurveyMax(event.target.value)}
                        />
                      </label>
                    </div>
                  </fieldset>
                )}
                <button type="submit" className="btn accent" disabled={saving}>
                  {saving ? "Saving…" : "Save survey"}
                </button>
              </form>
            </section>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandSurveysPage = BrandSurveysPage;
