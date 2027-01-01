import Std
namespace ConstraintStudy
namespace CompletionStudy
-- Resolved keys and bodies. Factor out the old derivation language.
abbrev Key := Nat
abbrev Signature := List (Key × Option Key)
abbrev Methods := List (Key × Key)

def covers (need supplied : List Key) :=
  need.Nodup ∧ supplied.Nodup ∧ ∀ k, k ∈ need ↔ k ∈ supplied

def ready (sig : Signature) (methods : Methods) (types bindings : List Key) :=
  covers types bindings ∧
  (sig.map Prod.fst).Nodup ∧ (methods.map Prod.fst).Nodup ∧
  (∀ d ∈ methods, d.1 ∈ sig.map Prod.fst) ∧
  (∀ d ∈ sig, d.2 = none → d.1 ∈ methods.map Prod.fst)

theorem bare (s : Signature) (types : List Key) :
    ready s [] types [] ↔ types = [] ∧ (s.map Prod.fst).Nodup ∧
      ∀ d ∈ s, d.2 ≠ none := by
  cases types <;> simp [ready,covers] <;> grind

theorem marker : ready [] [] [] [] := by simp [bare]

theorem typeOnly (k : Key) :
    ¬ready [] [] [k] [] ∧ ready [] [] [k] [k] := by
  simp [ready,covers]

def target (sig : Signature) (b : Methods) (k : Key) :=
  (b.lookup k).or ((sig.lookup k).join)

theorem throughSibling {s : Signature} {b : Methods} {k f j g : Key}
    (d : s.lookup k = some (some f)) (no : b.lookup k = none)
    (ov : b.lookup j = some g) :
    target s b k = some f ∧ target s b j = some g := by
  simp [target,d,no,ov]

-- An exact compiler derivation supplies bodies only at required keys.
def exactBodies (s : Signature) (b : Methods) :=
  ∀ k, (b.lookup k).isSome = true ↔ s.lookup k = some none

theorem inherited {s : Signature} {b : Methods} {k f : Key}
    (ok : exactBodies s b) (d : s.lookup k = some (some f)) :
    target s b k = some f := by
  have missing : b.lookup k = none := by
    cases e : b.lookup k with
    | none => rfl
    | some g =>
      have h := (ok k).mp (by rw [e]; rfl)
      simp [d] at h
  simp [target,missing,d]

theorem changed {s t : Signature} {b : Methods} {k f : Key}
    (ok : exactBodies s b) (required : s.lookup k = some none)
    (now : t.lookup k = some (some f)) : ¬ exactBodies t b := by
  intro fresh
  have h := (fresh k).mp ((ok k).mpr required)
  simp [now] at h
end CompletionStudy
end ConstraintStudy
