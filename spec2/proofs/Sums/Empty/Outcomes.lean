import Sums.Empty.Values
namespace Zero
variable {A B : Type}

-- Summarise an outcome with its prior observations. The log parameter
-- may itself include an infinite trace. This is not a timing model.
inductive Exit (α : Type)
  | done (x : α)
  | error (id : Nat)
  | fault (id : Nat)
  | diverge
  deriving Repr, DecidableEq

def after (k : A → B) : Exit A → Exit B
  | .done x => .done (k x)
  | .error id => .error id
  | .fault id => .fault id
  | .diverge => .diverge

def eliminate (e : Empty) : A := nomatch e
def propagate {Log : Type} (x : Log × Exit Empty) : Log × Exit A :=
  (x.1,after eliminate x.2)

theorem neverReturns (x : Exit Empty) (a : A) : after eliminate x ≠ .done a := by
  cases x with
  | done e => cases e
  | _ => simp [after]
theorem preserveLog {Log : Type} (x : Log × Exit Empty) :
    (propagate (A:=A) x).1 = x.1 := rfl
theorem noRecovery (x : Exit Empty) (f : A → B) :
    after f (after eliminate x) = after eliminate x := by
  cases x with
  | done e => cases e
  | _ => rfl

-- Mapping the success-only projection must not swallow earlier effects.
theorem keepOutcome (x : Exit (Sum A Empty)) :
    after Sum.inl (after removeFailure x) = x := by
  cases x with
  | done v => simp [after,outcomeRound]
  | _ => rfl

def Total (f : A → Exit B) := ∀ x, ∃ y, f x = .done y
theorem impossibleTotal (f : A → Exit Empty) :
    Total f ↔ ∀ _ : A, False := by
  constructor
  · intro t x; obtain ⟨y,_⟩ := t x; cases y
  · exact fun no x => False.elim (no x)
theorem closureExists (A : Type) : Nonempty (A → Exit Empty) :=
  ⟨fun _ => .diverge⟩
theorem closureChoice :
    (fun _ : Unit => Exit.diverge (α:=Empty)) ≠ (fun _ => .fault 0) := by
  intro h; have := congrFun h (); contradiction
theorem noDefault : ¬ Nonempty (Unit → Empty) := by
  rintro ⟨f⟩; exact Empty.elim (f ())

-- No comparison can be called on Empty. The zero-element container
-- can still have a result without any element comparison.
theorem noComparison (eq : Empty → Empty → Bool) : ∀ x, eq x x = true := by
  intro x; cases x
theorem compareOptions (eq : Empty → Empty → Bool) (x y : Option Empty) :
    (match x,y with
     | none,none => true
     | some a,some b => eq a b
     | _,_ => false) = true := by
  rw [onlyNone x,onlyNone y]

-- A single normal value does not mean that its producer may be erased.
#guard propagate (A:=Bool) ([1,2],.error 7) == ([1,2],.error 7)
#guard propagate (A:=Unit) ([1],.fault 3) == ([1],.fault 3)
#guard propagate (A:=Nat) ([2],.diverge) == ([2],.diverge)
#guard after (fun _ => ()) (.fault 21 : Exit Unit) != .done ()
#guard after removeFailure (.done (.inl 7)) == .done 7
end Zero
