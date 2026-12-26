import Matching.Execution.Source

namespace SumCases
open Ordered
variable {V S E R : Type}

-- An explicit multi-case test has a resolved classifier and a resolved tag.
-- A tag selector returns the payload exactly on that case. Nullary cases
-- return a unit payload. Numeric selector IDs are local to the matched value.
inductive Test (V : Type) where
  | ordinary (p : Pat V)
  | active (classifier tag : Nat) (p : Test V)
  | field (id : Nat) (p : Test V)
  | both (p q : Test V)
  | alt (p q : Test V)

-- Direct interpretation of the additional case form.
def attempt (w : World V) (x : V) (e : Env V) : Test V → Attempt V
  | .ordinary p => tryPat w x e p
  | .active i tag p =>
    match w.view i x with
    | .fault k => .fault k
    | .diverges => .diverges
    | .done y =>
      match w.select tag y with
      | none => .done none
      | some payload => attempt w payload e p
  | .field i p =>
    match w.select i x with
    | none => .done none
    | some y => attempt w y e p
  | .both p q =>
    Views.thenDo (attempt w x e p) fun found =>
      match found with
      | some env => attempt w x env q
      | none => .done none
  | .alt p q =>
    Views.thenDo (attempt w x e p) fun found =>
      match found with
      | some env => .done (some env)
      | none => attempt w x e q

-- One view for the entire family. Never give each case its own view ID.
def erase : Test V → Pat V
  | .ordinary p => p
  | .active i tag p => .via i (.slot tag (erase p))
  | .field i p => .slot i (erase p)
  | .both p q => .both (erase p) (erase q)
  | .alt p q => .alt (erase p) (erase q)

theorem pattern_eq (w : World V) (x : V) (e : Env V) (p : Test V) :
    tryPat w x e (erase p) = attempt w x e p := by
  induction p generalizing x e with
  | ordinary => rfl
  | active i tag p ih =>
    cases h : w.view i x with
    | done y =>
      cases k : w.select tag y <;> simp only [erase,tryPat,h,Views.thenDo,k,attempt,ih]
    | _ => simp only [erase,tryPat,h,Views.thenDo,attempt]
  | field i p ih =>
    cases h : w.select i x <;> simp only [erase,tryPat,attempt,h,ih]
  | both p q ih ik | alt p q ih ik =>
    simp only [erase,tryPat,attempt,ih,ik]
    rfl

structure Row (V S E R : Type) where
  test : Test V
  guard : Env V → S → Action S E Bool
  body : Env V → S → Action S E R

def emitRow (r : Row V S E R) : Arm V S E R := ⟨erase r.test,r.guard,r.body⟩

-- Use the agreed guard semantics. runGuard reads only guard and body.
def run (w : World V) (fallback : S → Action S E R) :
    List (Row V S E R) → S → Action S E R
  | [], s => fallback s
  | r :: rs, s =>
    resume s (attempt w w.root [] r.test)
      (fun e => runGuard (emitRow r) e s (run w fallback rs)) (run w fallback rs s)

theorem whole_match (w : World V) (fallback : S → Action S E R)
    (rs : List (Row V S E R)) (s : S) :
    observe (execute w fallback (rs.map emitRow) s) = run w fallback rs s := by
  rw [correct]
  induction rs generalizing s with
  | nil => rfl
  | cons r rs ih =>
    simp only [List.map,source,run,funext ih]
    rw [show (emitRow r).pat = erase r.test from rfl, pattern_eq]

theorem one_observation (w : World V) (fallback : S → Action S E R)
    (rs : List (Row V S E R)) (s : S) :
    (calls (execute w fallback (rs.map emitRow) s).events).Nodup :=
  atMostOnce w fallback _ s

end SumCases
