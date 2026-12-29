// exportKit(kit, dir): a kit as WAV files plus sounds.json, for Unity, Godot or anything else that plays files. Node only.
// It only ever writes inside dir, and starts nothing.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NAME, SR } from './dsp.js';
import { wav } from './core.js';
import { order, perform } from './game-worker.js';

/** A name that is safe as a file name on every system. Two sounds never share one, also where big and small letters are the same. */
export function fileNames(names) {
  const used = new Set();
  return Object.fromEntries(names.map((name) => {
    const plain = name.normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/^[_-]+|[_-]+$/g, '').slice(0, 60) || 'sound'; let file = plain;
    for (let i = 2; used.has(file.toLowerCase()); i++) file = `${plain}-${i}`;
    used.add(file.toLowerCase()); return [name, file];
  }));
}

// A "smpl" note at the end of a WAV says where it loops. Godot and most audio tools read it.
function looped(bytes) {
  const out = new Uint8Array(bytes.length + 68), v = new DataView(out.buffer); out.set(bytes); let i = bytes.length;
  for (const c of 'smpl') out[i++] = c.charCodeAt(0);
  for (const x of [60, 0, 0, Math.round(1e9 / SR), 60, 0, 0, 0, 1, 0, 0, 0, 0, (bytes.length - 44) / v.getUint16(32, true) - 1, 0, 0]) { v.setUint32(i, x, true); i += 4; }
  v.setUint32(4, out.length - 8, true); return out;
}

export function exportKit(kit, dir) {
  if (kit?.kind !== 'kit') throw new Error('exportKit() needs a kit: kit({ jump: { takes: 4, make: seed => sound(...) } })');
  mkdirSync(dir, { recursive: true });
  const files = [], names = fileNames(Object.keys(kit.sounds)), list = Object.keys(kit.sounds).map((name) => ({ name, loop: false, takes: [] }));
  const write = (file, data) => { const path = join(dir, file); rmSync(path, { force: true }); writeFileSync(path, data, { flag: 'wx' }); files.push(path); }; // removing first means a link left here is never followed
  for (const job of order(kit.sounds)) {
    const clip = perform(kit.sounds, job), file = `${names[job.name]}_${job.take + 1}.wav`, s = list.find((x) => x.name === job.name), bytes = wav(clip, { bits: 16 }); // games ship many small files, so they stay at 16 bits
    s.loop ||= !!clip.loop; s.takes[job.take] = { file, seconds: clip.seconds, level: clip.level }; write(file, clip.loop ? looped(bytes) : bytes);
  }
  const sounds = list.map((s) => ({ name: s.name, loop: s.loop, seconds: Math.max(...s.takes.map((t) => t.seconds)), level: Math.max(...s.takes.map((t) => t.level)), takes: s.takes }));
  write('sounds.json', `${JSON.stringify({ made: NAME, sampleRate: SR, sounds }, null, 2)}\n`);
  write('FoleyKit.cs', UNITY); write('foley_kit.gd', godot(sounds));
  return { files };
}

const UNITY = `// Plays the sounds next to this file in Unity.
// 1. Put this whole folder in Assets/Resources/Foley
// 2. Add FoleyKit to one object in your first scene
// 3. FoleyKit.Play("jump");  FoleyKit.StartLoop("theme", fade: 1f);  FoleyKit.StopLoop("theme", fade: 2f);
using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;

public class FoleyKit : MonoBehaviour
{
    [Serializable] class Take { public string file = ""; }
    [Serializable] class Entry { public string name = ""; public bool loop = false; public Take[] takes = null; }
    [Serializable] class Kit { public Entry[] sounds = null; }
    class Loaded { public AudioClip[] clips; public int last = -1; }

    public string folder = "Foley"; // inside a Resources folder
    public int voices = 16;
    [Range(0, 3)] public float pitchVariance = 0.4f; // semitones
    [Range(0, 6)] public float levelVariance = 1.5f; // decibels

    static FoleyKit me;
    readonly Dictionary<string, Loaded> sounds = new Dictionary<string, Loaded>();
    readonly Dictionary<string, AudioSource> loops = new Dictionary<string, AudioSource>();
    AudioSource[] pool;
    int next;

    void Awake()
    {
        if (me != null) { Destroy(gameObject); return; }
        me = this;
        DontDestroyOnLoad(gameObject);
        pool = new AudioSource[voices];
        for (int i = 0; i < voices; i++) pool[i] = NewSource();
        var list = Resources.Load<TextAsset>(folder + "/sounds");
        if (list == null) { Debug.LogError("FoleyKit: no Resources/" + folder + "/sounds.json"); return; }
        foreach (var s in JsonUtility.FromJson<Kit>(list.text).sounds)
        {
            var clips = new AudioClip[s.takes.Length];
            for (int i = 0; i < clips.Length; i++) clips[i] = Resources.Load<AudioClip>(folder + "/" + s.takes[i].file.Replace(".wav", ""));
            sounds[s.name] = new Loaded { clips = clips };
        }
    }

    AudioSource NewSource()
    {
        var a = gameObject.AddComponent<AudioSource>();
        a.playOnAwake = false;
        return a;
    }

    AudioClip Pick(string name)
    {
        if (!sounds.TryGetValue(name, out var s))
        {
            Debug.LogError("FoleyKit: no sound \\"" + name + "\\". Use: " + string.Join(", ", sounds.Keys));
            return null;
        }
        int n = s.clips.Length, i = UnityEngine.Random.Range(0, n);
        if (n > 1 && i == s.last) i = (i + UnityEngine.Random.Range(1, n)) % n; // never the same take twice in a row
        s.last = i;
        return s.clips[i];
    }

    public static void Play(string name, float volume = 1f, float pan = 0f, float pitch = 1f)
    {
        if (me == null) return;
        var clip = me.Pick(name);
        if (clip == null) return;
        var a = me.pool[me.next];
        me.next = (me.next + 1) % me.pool.Length;
        a.Stop();
        a.clip = clip;
        a.panStereo = pan;
        a.volume = volume * Mathf.Pow(10f, -UnityEngine.Random.Range(0f, me.levelVariance) / 20f);
        a.pitch = pitch * Mathf.Pow(2f, UnityEngine.Random.Range(-me.pitchVariance, me.pitchVariance) / 12f);
        a.Play();
    }

    public static void StartLoop(string name, float fade = 0f, float volume = 1f)
    {
        if (me == null || me.loops.ContainsKey(name)) return;
        var clip = me.Pick(name);
        if (clip == null) return;
        var a = me.NewSource();
        a.clip = clip;
        a.loop = true;
        a.volume = fade > 0f ? 0f : volume;
        a.Play();
        me.loops[name] = a;
        if (fade > 0f) me.StartCoroutine(me.Fade(a, volume, fade, false));
    }

    public static void StopLoop(string name, float fade = 0.05f)
    {
        if (me == null || !me.loops.TryGetValue(name, out var a)) return;
        me.loops.Remove(name);
        me.StartCoroutine(me.Fade(a, 0f, fade, true));
    }

    IEnumerator Fade(AudioSource a, float to, float secs, bool remove)
    {
        float from = a.volume;
        for (float t = 0f; t < secs && a != null; t += Time.unscaledDeltaTime)
        {
            if (!remove && !loops.ContainsValue(a)) yield break; // it was stopped while still fading in
            a.volume = Mathf.Lerp(from, to, t / secs);
            yield return null;
        }
        if (a == null) yield break;
        a.volume = to;
        if (remove) Destroy(a);
    }
}
`;

const godot = (sounds) => `# Plays the sounds next to this file in Godot 4.
# 1. Put this whole folder in your project
# 2. Project Settings > Globals > Autoload: add foley_kit.gd with the name Foley
# 3. Foley.play("jump")   Foley.start("theme", 1.0)   Foley.stop("theme", 2.0)
extends Node

const VOICES := 16
const PITCH_VARIANCE := 0.4 # semitones
const LEVEL_VARIANCE := 1.5 # decibels
# The same list as sounds.json, kept here so it is never left out of an exported game.
const SOUNDS := {
${sounds.map((s) => `\t${JSON.stringify(s.name)}: [${s.takes.map((t) => JSON.stringify(t.file)).join(', ')}],`).join('\n')}
}

var _takes := {}
var _last := {}
var _loops := {}
var _pool: Array[AudioStreamPlayer] = []
var _next := 0

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	var folder: String = get_script().resource_path.get_base_dir()
	for sound in SOUNDS:
		_takes[sound] = SOUNDS[sound].map(func(file): return load(folder.path_join(file)))
	for i in VOICES:
		_pool.append(AudioStreamPlayer.new())
		add_child(_pool[i])

func _pick(sound: String) -> AudioStream:
	if not _takes.has(sound):
		push_error("Foley: no sound \\"%s\\". Use: %s" % [sound, ", ".join(SOUNDS.keys())])
		return null
	var n: int = _takes[sound].size()
	var i := randi() % n
	if n > 1 and i == _last.get(sound, -1): # never the same take twice in a row
		i = (i + randi_range(1, n - 1)) % n
	_last[sound] = i
	return _takes[sound][i]

func play(sound: String, volume_db := 0.0, pitch := 1.0) -> void:
	var stream := _pick(sound)
	if stream == null:
		return
	var p := _pool[_next]
	_next = (_next + 1) % VOICES
	p.stream = stream
	p.volume_db = volume_db - randf() * LEVEL_VARIANCE
	p.pitch_scale = pitch * pow(2.0, randf_range(-PITCH_VARIANCE, PITCH_VARIANCE) / 12.0)
	p.play()

func start(sound: String, fade := 0.0, volume_db := 0.0) -> void:
	if _loops.has(sound):
		return
	var stream := _pick(sound)
	if stream == null:
		return
	if stream is AudioStreamWAV:
		stream = stream.duplicate()
		stream.loop_mode = AudioStreamWAV.LOOP_FORWARD
		stream.loop_begin = 0
		stream.loop_end = roundi(stream.get_length() * stream.mix_rate)
	var p := AudioStreamPlayer.new()
	add_child(p)
	p.stream = stream
	p.volume_db = -60.0 if fade > 0.0 else volume_db
	p.play()
	_loops[sound] = p
	if fade > 0.0:
		p.set_meta("fade", create_tween())
		p.get_meta("fade").tween_property(p, "volume_db", volume_db, fade).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_EXPO)

func stop(sound: String, fade := 0.05) -> void:
	if not _loops.has(sound):
		return
	var p: AudioStreamPlayer = _loops[sound]
	_loops.erase(sound)
	if p.has_meta("fade"):
		p.get_meta("fade").kill()
	var t := create_tween()
	t.tween_property(p, "volume_db", -60.0, fade)
	t.tween_callback(p.queue_free)
`;
