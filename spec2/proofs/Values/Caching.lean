namespace Caching
-- V and E range over observable answers and fault payloads. The body
-- has no expected failure. Its evaluation is abstracted by an outcome.
inductive Answer (V E : Type) where
  | ok (v : V) | fault (e : E) | diverge
  deriving DecidableEq, Repr

variable {K V E : Type}
abbrev Table (K V : Type) := List (K × V)
def find (same : K → K → Bool) (key : K) : Table K V → Option V
  | [] => none
  | (k,v)::rest => if same key k then some v else find same key rest

def call (same : K → K → Bool) (f : K → Answer V E) (k : K)
    (t : Table K V) : Answer V E × Table K V :=
  match find same k t with
  | some v => (.ok v,t)
  | none => match f k with
    | .ok v => (.ok v,(k,v)::t)
    | other => (other,t)

def Sound (same : K → K → Bool) (f : K → Answer V E) :=
  ∀ k j, same k j = true → f k = f j
def Valid (f : K → Answer V E) (t : Table K V) :=
  ∀ p ∈ t, f p.1 = .ok p.2

theorem hit {same : K → K → Bool} {f : K → Answer V E}
    (h : Sound same f) (k : K) {t : Table K V} (ok : Valid f t) {v : V}
    (found : find same k t = some v) : f k = .ok v := by
  induction t with
  | nil => contradiction
  | cons p rest ih =>
    obtain ⟨j,w⟩ := p
    rw [find] at found
    split at found
    · rename_i eq
      cases found
      exact (h k j eq).trans (ok (j,v) (by simp))
    · exact ih (fun p mem => ok p (by simp [mem])) found

theorem correct {same : K → K → Bool} {f : K → Answer V E}
    (h : Sound same f) (k : K) {t : Table K V} (ok : Valid f t) :
    (call same f k t).1 = f k ∧ Valid f (call same f k t).2 ∧
    ((∀ v, f k ≠ .ok v) → (call same f k t).2 = t) := by
  unfold call
  cases e : find same k t with
  | some v => exact ⟨(hit h k ok e).symm,ok,fun _ => rfl⟩
  | none =>
    cases v : f k with
    | fault | diverge => exact ⟨rfl,ok,fun _ => rfl⟩
    | ok a =>
      refine ⟨rfl,?_,fun bad => False.elim (bad a rfl)⟩
      intro p hp
      rcases List.mem_cons.mp hp with rfl|mem
      · exact v
      · exact ok p mem

-- Decimal equal at one and two places. The numerical test accepts the
-- wrong cache entry even when that entry was valid for its original key.
def places (k : Bool) : Answer Nat Unit := .ok (if k then 2 else 1)
theorem wrongKey :
    Valid places [(false,1)] ∧
    (call (fun _ _ => true) places true [(false,1)]).1 ≠ places true := by
  constructor
  · simp [Valid,places]
  · decide

-- Observations by a consumer of a lazy sequence, up to any finite
-- number of pulls. None ends the sequence. A returned tail is a cursor.
variable {A S : Type}
abbrev Step (A S E : Type) := Answer (Option (A × S)) E
def prefixOf (step : S → Step A S E) : Nat → S → List (Step A S E)
  | 0,_ => []
  | n+1,s =>
    let r := step s
    r :: match r with
      | .ok (some (_,next)) => prefixOf step n next
      | _ => []

def cached (step : S → Step A S E) (same : S → S → Bool) :
    Nat → S → Table S (Option (A × S)) → List (Step A S E)
  | 0,_,_ => []
  | n+1,s,t =>
    let (r,t') := call same step s t
    r :: match r with
      | .ok (some (_,next)) => cached step same n next t'
      | _ => []

theorem everyPrefix {same : S → S → Bool} {step : S → Step A S E}
    (h : Sound same step) (n : Nat) (s : S) {t : Table S (Option (A × S))} (ok : Valid step t) :
    cached step same n s t = prefixOf step n s := by
  induction n generalizing s t with
  | zero => rfl
  | succ n ih =>
    obtain ⟨eq,next,_⟩ := correct h s ok
    simp only [cached,prefixOf,eq]
    cases step s with
    | fault | diverge => rfl
    | ok a =>
      cases a with
      | none => rfl
      | some p => exact congrArg (List.cons _) (ih p.2 next)

-- A source-level memoized function and compiler-introduced sharing
-- are different programs when evaluating the body emits diagnostics.
def emits (same : K → K → Bool) (k : K) (t : Table K V) (line : Nat) :=
  match find same k t with
  | some _ => []
  | none => [line]
theorem explicitHit (n : Nat) :
    let f : Nat → Answer Nat Unit := fun x => .ok (x+x)
    let t := (call (· == ·) f n []).2
    emits (· == ·) n ([] : Table Nat Nat) n ++ emits (· == ·) n t n = [n] := by
  simp [call,find,emits]
end Caching
