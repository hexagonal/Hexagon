-- One pure view at one subject position. Each arm may skip the view,
-- reject, select a result, fault or diverge. A fault carries its identity.
inductive Outcome (α : Type) where
  | done (a : α)
  | fault (id : Nat)
  | diverges
  deriving DecidableEq

namespace Views
open Outcome
variable {V R A : Type}

def thenDo (o : Outcome A) (f : A → Outcome R) : Outcome R :=
  match o with
  | done x => f x
  | fault i => fault i
  | diverges => diverges

inductive Arm (V R : Type) where
  | plain (test : Outcome (Option R))
  | via (test : V → Outcome (Option R))

def check (v : Outcome V) : Arm V R → Outcome (Option R)
  | .plain t => t
  | .via f => thenDo v f

def proceed (t : Outcome (Option R)) (rest : Outcome R) : Outcome R :=
  thenDo t (fun hit => match hit with | some r => done r | none => rest)

-- Denotations, not a strict operational implementation. A rejected test
-- continues with the next arm. Failure and divergence do not fall through.
def ordered (v : Outcome V) (last : Outcome R) : List (Arm V R) → Outcome R
  | [] => last
  | a :: as => proceed (check v a) (ordered v last as)

-- After the first read, replace every later use at this position by a
-- test on the saved value. The residual matcher cannot call a view.
def saved (x : V) (last : Outcome R) : List (Arm V R) → Outcome R
  | [] => last
  | .plain t :: as => proceed t (saved x last as)
  | .via f :: as => proceed (f x) (saved x last as)

def firstUse (v : Outcome V) (last : Outcome R) : List (Arm V R) → Outcome R
  | [] => last
  | .plain t :: as => proceed t (firstUse v last as)
  | .via f :: as => thenDo v (fun x => proceed (f x) (saved x last as))

theorem reuse (x : V) (z : Outcome R) (as : List (Arm V R)) :
    saved x z as = ordered (.done x) z as := by
  induction as with
  | nil => rfl
  | cons a as ih => cases a <;> simp [saved, ordered, ih, check, thenDo]

theorem demand (v : Outcome V) (z : Outcome R) (as : List (Arm V R)) :
    firstUse v z as = ordered v z as := by
  induction as with
  | nil => rfl
  | cons a as ih =>
    cases a with
    | plain t => simp only [firstUse, ordered, check, ih]
    | via f =>
      cases v with
      | done x => simp only [firstUse, ordered, check, thenDo, reuse]
      | fault _ => rfl
      | diverges => rfl

def eager (v : Outcome V) (z : Outcome R) (as : List (Arm V R)) :=
  thenDo v (fun x => saved x z as)

theorem eagerWhenTotal (v : Outcome V) (z : Outcome R) (as : List (Arm V R))
    (h : ∃ x, v = done x) : eager v z as = ordered v z as := by
  obtain ⟨x,rfl⟩ := h
  exact reuse x z as

def exampleArms : List (Arm Nat Nat) :=
  [.plain (.done (some 0)), .via (fun n => .done (some n))]

theorem earlyFault :
    ordered (.fault 1) (.done 2) exampleArms = .done 0 ∧
    eager (.fault 1) (.done 2) exampleArms = .fault 1 := by decide

theorem earlyLoop :
    ordered .diverges (.done 2) exampleArms = .done 0 ∧
    eager .diverges (.done 2) exampleArms = .diverges := by decide

end Views
