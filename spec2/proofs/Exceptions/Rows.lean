import Exceptions.Eliminate
namespace Rows
open Bridge Eliminate
variable {A B C E F : Type}

-- A compiled arm returns none on mismatch or false guard. Returning a
-- payload that happens to be none is a successful some none. Inputs
-- include any shared view observations already determined for this match.
abbrev Step (E F A : Type) := Run E F (Option A)

def row (probe : Run E F (Option B)) (whenOk : B → Run E F Bool)
    (body : B → Run E F A) : Step E F A :=
  next probe fun
    | none => pureRun none
    | some b => next (whenOk b) fun yes =>
        if yes then next (body b) (fun a => pureRun (some a))
        else pureRun none

def select (xs : List (Step E F A)) (otherwise : Run E F A) : Run E F A :=
  match xs with
  | [] => otherwise
  | x :: rest => next x fun
      | none => select rest otherwise
      | some a => pureRun a

def dispatch (xs : Thrown E F → List (Step E F A)) (x : Thrown E F) :=
  select (xs x) (propagate x)

theorem miss (t : List Nat) (g : B → Run E F Bool) (b : B → Run E F A) :
    row (t,.ret none) g b = (t,.ret none) := by simp [row,next,pureRun]

theorem guardFalse (t u : List Nat) (x : B) (b : B → Run E F A) :
    row (t,.ret (some x)) (fun _ => (u,.ret false)) b =
      (t ++ u,.ret none) := by simp [row,next,pureRun]

theorem guardRaises (t u : List Nat) (x : B) (e : E) (b : B → Run E F A)
    (rest : List (Step E F A)) (k : Run E F A) :
    select (row (t,.ret (some x)) (fun _ => (u,.raised e)) b :: rest) k =
      (t ++ u,.raised e) := by rfl

theorem selected (t u : List Nat) (x : B) (b : B → Run E F A)
    (rest : List (Step E F A)) (k : Run E F A) :
    select (row (t,.ret (some x)) (fun _ => (u,.ret true)) b :: rest) k =
      (t ++ u ++ (b x).1,(b x).2) := by
  cases h : b x with
  | mk v o => cases o <;> simp [row,select,next,pureRun,h,List.append_assoc]

theorem split (xs ys : List (Step E F A)) (k : Run E F A) :
    select (xs ++ ys) k = select xs (select ys k) := by
  induction xs with
  | nil => rfl
  | cons x rest ih =>
    rcases x with ⟨t,o⟩
    rcases o with (_ | _) | _ | _ | _ <;> simp [select,next,ih]

-- A fall-through preserves the original throwable and all prior observations.
theorem rethrow (xs : List (Step E F A)) (h : ∀ x ∈ xs, x.2 = .ret none)
    (v : Thrown E F) :
    select xs (propagate v) = (xs.flatMap Prod.fst,(propagate (B:=A) v).2) := by
  induction xs with
  | nil => cases v <;> rfl
  | cons x rest ih =>
    rcases x with ⟨t,o⟩
    have e : o = .ret none := h (t,o) (by simp)
    have g := ih (fun x hx => h x (List.mem_cons_of_mem _ hx))
    subst o
    simp [select,next,g]

def blocksFallback (xs : List (Step E F A)) := ∃ x ∈ xs, x.2 ≠ .ret none

theorem defaultIrrelevant (xs : List (Step E F A)) (h : blocksFallback xs)
    (k j : Run E F A) : select xs k = select xs j := by
  induction xs with
  | nil => simp [blocksFallback] at h
  | cons x rest ih =>
    rcases x with ⟨t,o⟩
    rcases o with (_ | a) | e | f | _
    · have t' : blocksFallback rest := by simpa [blocksFallback] using h
      simp [select,next,ih t']
    all_goals rfl

theorem sources (xs : List (Step E F A)) (k : Run E F A) :
    raises (select xs k) → (∃ x ∈ xs, raises x) ∨ (raises k ∧ ¬ blocksFallback xs) := by
  induction xs with
  | nil => simp [select,blocksFallback]
  | cons x rest ih =>
    rcases x with ⟨t,o⟩
    rcases o with (_ | a) | e | f | _
    · simpa [select,next,blocksFallback,raises] using ih
    all_goals simp [select,next,raises,pureRun]

-- Combine catch coverage with the effect contribution of all rows.
-- H can be any conservative bound, e.g. disjunction of callback effects.
theorem failureMask (m : Run E F A) (ok : A → Run E F C)
    (xs : Thrown E F → List (Step E F C)) (base H covered : Prop)
    (hm : raises m → base)
    (hn : ∀ a, raises (ok a) → H)
    (hr : ∀ v x, x ∈ xs v → raises x → H)
    (hc : covered → ∀ e, blocksFallback (xs (.inl e))) :
    raises (route m ok (dispatch xs)) → H ∨ (base ∧ ¬ covered) := by
  apply effectBound m ok (dispatch xs) base H covered hm hn
  · intro e h
    rcases sources _ _ h with ⟨x,hx,r⟩ | ⟨_,n⟩
    · exact Or.inl (hr _ _ hx r)
    · exact Or.inr (fun c => n (hc c e))
  · intro f h
    rcases sources _ _ h with ⟨x,hx,r⟩ | ⟨p,_⟩
    · exact hr _ _ hx r
    · simp [propagate,release,raises] at p

-- Gate before evaluation. No view, test or guard in this ordinary
-- alternative may be forced simply to discover an incoming fault.
def ordinary (probe : E → Step E F A) : Thrown E F → Step E F A
  | .inl e => probe e
  | .inr _ => pureRun none

theorem faultTransparent (ps : List (E → Step E F A)) (f : F) :
    select (ps.map (fun p => ordinary p (.inr f))) (propagate (.inr f)) =
      (propagate (.inr f) : Run E F A) := by
  induction ps with
  | nil => rfl
  | cons p ps ih =>
    simp [select,next,ordinary,pureRun] at ih ⊢
    simp [ih]

def skip : Step Nat Nat Nat := ([1],.ret none)
def hit : Step Nat Nat Nat := ([2],.ret (some 8))
def stop : Step Nat Nat Nat := ([3],.fault 5)
def loopStep : Step Nat Nat Nat := ([4],.diverged)
#guard select [skip,hit,stop] (propagate (.inl 7)) == ([1,2],.ret 8)
#guard select [skip,stop,hit] (propagate (.inl 7)) == ([1,3],.fault 5)
#guard select [skip,loopStep,hit] (propagate (.inl 7)) == ([1,4],.diverged)
#guard select [skip,skip] (propagate (.inr 8)) == ([1,1],.fault 8)
#guard select [skip,skip] (propagate (.inl 8)) == ([1,1],.raised 8)
end Rows
