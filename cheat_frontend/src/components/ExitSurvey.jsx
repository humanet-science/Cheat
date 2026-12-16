import React, { useState, useRef } from "react";
import { getAPIBaseURL } from "../config";
import { report } from "../utils/clientLogger";

// Delays before each retry of the survey POST (a "Failed to fetch" is usually a brief network drop)
const RETRY_DELAYS_MS = [1000, 2000, 4000];

export async function postSurvey(body) {
    let lastError;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt - 1]));
        try {
            const res = await fetch(`${getAPIBaseURL()}/api/survey`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body,
            });
            if (res.ok) return;
            lastError = new Error(`HTTP ${res.status}`);
        } catch (e) {
            lastError = e;
        }
        console.warn(`Survey submit attempt ${attempt + 1} failed: ${lastError}`);
    }
    throw lastError;
}

const labelClassName = "block text-sm font-medium text-gray-700 mb-3";

function RadioGroup({ options, value, onChange, name, vertical = false }) {
    return (
        <div className={vertical ? "flex flex-col gap-2" : "flex flex-wrap gap-6"}>
            {options.map(({ value: optValue, label }) => (
                <label key={optValue} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                    <input
                        type="radio"
                        name={name}
                        checked={value === optValue}
                        onChange={() => onChange(optValue)}
                        className="accent-blue-500"
                    />
                    {label}
                </label>
            ))}
        </div>
    );
}

const NOT_SURE = "Not sure";

function NumberScale({ min, max, leftLabel, rightLabel, value, onChange, name, allowNotSure = false }) {
    const points = Array.from({ length: max - min + 1 }, (_, i) => min + i);
    return (
        <div className="flex items-center gap-4 py-1">
            <span className="text-sm text-gray-500 w-28 text-right shrink-0">{leftLabel}</span>
            <div className="flex-1 flex justify-between">
                {points.map((n) => (
                    <label key={n} className="flex flex-col items-center gap-1 text-sm text-gray-700 cursor-pointer">
                        <input
                            type="radio"
                            name={name}
                            checked={value === n}
                            onChange={() => onChange(n)}
                            className="accent-blue-500 w-4 h-4"
                        />
                        {n}
                    </label>
                ))}
            </div>
            <span className="text-sm text-gray-500 w-28 shrink-0">{rightLabel}</span>
            {allowNotSure && (
                <label className="flex flex-col items-center gap-1 text-sm text-gray-700 cursor-pointer border-l border-gray-200 pl-4 shrink-0">
                    <input
                        type="radio"
                        name={name}
                        checked={value === NOT_SURE}
                        onChange={() => onChange(NOT_SURE)}
                        className="accent-blue-500 w-4 h-4"
                    />
                    {NOT_SURE}
                </label>
            )}
        </div>
    );
}

const COMPOSITION_OPTIONS = [
    { value: "3_humans",        label: "Three other humans" },
    { value: "2_humans_1_ai",   label: "Two other humans and one AI agent" },
    { value: "1_human_2_ai",    label: "One other human and two AI agents" },
    { value: "3_ai",            label: "Three AI agents" },
];

// Self-reported strategy. Scales are stored as 1–5 (1 = left label, 5 = right label), "Not sure", or null if unanswered.
const STRATEGY_SCALES = [
    { key: "startRank",  text: "When the pile was cleared and it was my turn to start a new rank, I tended to…", leftLabel: "Always lie",  rightLabel: "Always play the truth" },
    { key: "noCards",    text: "When it was my turn and I didn't have the right cards, I tended to…",            leftLabel: "Always lie",  rightLabel: "Always call" },
    { key: "callVsPlay", text: "When I had the right cards and could also call the previous play, I tended to…", leftLabel: "Always play", rightLabel: "Always call" },
];

const LIE_SIZE_OPTIONS = [
    { value: "one",     label: "Play one card" },
    { value: "several", label: "Play several cards" },
    { value: NOT_SURE,  label: NOT_SURE },
];

// Keys are the attitude components (not shown to participants).
const AI_ATTITUDE_STATEMENTS = [
    { key: "behavioural", text: "I want to use AI in my daily life." },
    { key: "affective",   text: "I am afraid of AI." },
    { key: "cognitive",   text: "AI has many advantages." },
];

function Question({ label, children }) {
    return (
        <div className="border border-gray-200 rounded-lg p-5">
            <label className={labelClassName}>{label}</label>
            {children}
        </div>
    );
}

export default function ExitSurvey({ prolificId, gameId, onSubmit }) {
    const [otherPlayers, setOtherPlayers] = useState("");
    const [preferredPlayers, setPreferredPlayers] = useState("");
    const [enjoyment, setEnjoyment] = useState(NaN);
    const [fairChance, setFairChance] = useState(NaN);
    const [strategy, setStrategy] = useState({ startRank: NaN, noCards: NaN, callVsPlay: NaN });
    const [lieSize, setLieSize] = useState("");
    const [aiAttitudes, setAiAttitudes] = useState({ behavioural: NaN, affective: NaN, cognitive: NaN });
    const [submitted, setSubmitted] = useState(false);

    // Scales are stored as 1–5 (1 = left label, 5 = right label) or "Not sure"; NaN = unanswered → null.
    const scaleValue = (v) => (Number.isNaN(v) ? null : v);

    const latestData = useRef({});
    latestData.current = {
        strategy: {
            ...Object.fromEntries(Object.entries(strategy).map(([k, v]) => [k, scaleValue(v)])),
            lieSize: lieSize || null,
        },
        otherPlayers,
        preferredPlayers,
        enjoyment: scaleValue(enjoyment),
        fairChance: scaleValue(fairChance),
        aiAttitudes: Object.fromEntries(Object.entries(aiAttitudes).map(([k, v]) => [k, scaleValue(v)])),
    };

    async function handleSubmit(event) {
        event.preventDefault();
        if (submitted) return;
        setSubmitted(true);

        const payload = {
            prolific_id: prolificId,
            game_id: gameId ?? null,
            survey: { ...latestData.current },
        };
        try {
            await postSurvey(JSON.stringify(payload));
        } catch (e) {
            console.error("Failed to submit survey:", e);
            // Backup copy: the client log retries while offline and is saved to client_log.jsonl
            // (kind "survey_fallback", survey under "survey_payload") in the game's output folder.
            // Nested so the log's own prolific_id/game_id fields cannot overwrite the survey's.
            report("survey_fallback", { survey_payload: payload }, { immediate: true });
        }

        onSubmit();
    }


    if (submitted) {
        return (
            <div className="h-screen flex items-center justify-center">
                <p className="text-white text-lg">Submitting your responses...</p>
            </div>
        );
    }

    return (
        <div className="h-screen overflow-y-auto py-8 max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="bg-white p-8 rounded-2xl shadow-lg">
                <form className="space-y-8" onSubmit={handleSubmit}>
                    <div>
                        <h3 className="text-lg leading-6 font-medium text-gray-900">Exit Survey</h3>
                        <p className="mt-1 text-sm text-gray-500">Please answer the short survey below.</p>
                    </div>

                    <div className="space-y-6">
                        <Question label="Who were the other players in the game?">
                            <RadioGroup vertical options={COMPOSITION_OPTIONS} value={otherPlayers} onChange={setOtherPlayers} name="other-players" />
                        </Question>

                        <Question label="Rate your overall enjoyment playing the game.">
                            <NumberScale min={1} max={5} leftLabel="Not at all" rightLabel="Very much" value={enjoyment} onChange={setEnjoyment} name="enjoyment" />
                        </Question>

                        <Question label={<>Do you think you had a fair chance of winning?</>}>
                            <NumberScale min={1} max={5} leftLabel="Not at all" rightLabel="Very much" value={fairChance} onChange={setFairChance} name="fair-chance" />
                        </Question>

                        <Question label="If you were to play again, who would you prefer to play with?">
                            <RadioGroup vertical options={COMPOSITION_OPTIONS} value={preferredPlayers} onChange={setPreferredPlayers} name="preferred-players" />
                        </Question>

                        <Question label="How much do you agree with each of these statements?">
                            <div className="space-y-5">
                                {AI_ATTITUDE_STATEMENTS.map(({ key, text }) => (
                                    <div key={key}>
                                        <p className="text-sm text-gray-600 mb-1">{text}</p>
                                        <NumberScale
                                            min={1}
                                            max={5}
                                            leftLabel="Don't agree"
                                            rightLabel="Agree"
                                            value={aiAttitudes[key]}
                                            onChange={(v) => setAiAttitudes((prev) => ({ ...prev, [key]: v }))}
                                            name={`ai-attitude-${key}`}
                                        />
                                    </div>
                                ))}
                            </div>
                        </Question>

                        <Question label={<>Think about your strategy in the game and answer the following questions (a &ldquo;lie&rdquo; here refers to any play that isn&rsquo;t entirely truthful).</>}>
                            <div className="space-y-5">
                                {STRATEGY_SCALES.map(({ key, text, leftLabel, rightLabel }) => (
                                    <div key={key}>
                                        <p className="text-sm text-gray-600 mb-1">{text}</p>
                                        <NumberScale
                                            min={1}
                                            max={5}
                                            leftLabel={leftLabel}
                                            rightLabel={rightLabel}
                                            value={strategy[key]}
                                            onChange={(v) => setStrategy((prev) => ({ ...prev, [key]: v }))}
                                            name={`strategy-${key}`}
                                            allowNotSure
                                        />
                                    </div>
                                ))}
                                <div>
                                    <p className="text-sm text-gray-600 mb-2">When lying, I preferred to…</p>
                                    <RadioGroup options={LIE_SIZE_OPTIONS} value={lieSize} onChange={setLieSize} name="strategy-lie-size" />
                                </div>
                            </div>
                        </Question>

                    </div>

                    <div className="mb-12">
                        <button
                            type="submit"
                                className="w-full bg-green-500 hover:bg-green-600 text-white font-bold py-4 px-6 rounded-lg transition-colors text-lg"
                        >
                            Submit
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
