import Exceptions.Soundness
import Exceptions.Binders
namespace Policies
open Frontier Soundness Bridge Eliminate Rows

-- A single declared observation with two possible normal answers.
-- The same observation is shared by both rows.
def retry : Test Bool := .view id
def giveUp : Test Bool := .view (!·)
def policy := Test.alt retry giveUp
theorem complete : sufficient true policy := by
  apply (allHeads _ _).mpr
  intro h b hv
  cases b <;> simpa [policy,retry,giveUp,accepts] using hv

theorem oneCase : ¬ sufficient true retry := by
  intro h
  have := (allHeads _ _).mp h .foreign false rfl
  contradiction

-- The two views classify independently. No same-result assumption.
theorem differentViews :
    ¬ sufficient true (.alt (.view Prod.fst) (.view (fun p : Bool × Bool => !p.2))) := by
  intro h
  have := (allHeads _ _).mp h .foreign (false,true) rfl
  contradiction

-- There are two tests on the same matrix. Structural shadowing counts
-- all shapes. For completeness use only potentially inhabited shapes.
variable {P : Type}
def fills (p : Test P) (live : P → Prop) :=
  ∀ h z, live z → gap true p .any h z = false

theorem noStuck (p : Test P) (live : P → Prop) (deadWildcard : sufficient true p) :
    fills p live := by
  intro h z _
  have t := (allHeads _ _).mp deadWildcard h z
  cases e : accepts true h z (.any : Test P) with
  | false => simp [gap,e]
  | true => simp [gap,e,t e]

-- false is the impossible shape (Some(x) at Option(Never)).
theorem notConverse : fills retry (fun b => b = true) ∧ ¬ sufficient true retry := by
  refine ⟨?_,oneCase⟩
  intro h z hz
  subst z
  simp [gap,retry,accepts]

-- At the outermost catch, the fault gate must precede an ordinary
-- probe. A reached view may fault or diverge despite its pure arrow.
variable {A E F : Type}
def inspectPolicy (obs : Run E F Bool) (yes no : Run E F A) :=
  next obs (fun b => if b then yes else no)

def gated (v : Thrown E F) (look : Thrown E F → Run E F Bool) (yes no : Run E F A) :=
  match v with
  | .inr f => propagate (.inr f)
  | .inl _ => inspectPolicy (look v) yes no

theorem neverTouchesFault (f : F) (look : Thrown E F → Run E F Bool) (yes no : Run E F A) :
    gated (.inr f) look yes no = propagate (.inr f) := rfl

theorem viewBound (obs : Run E F Bool) (yes no : Run E F A) (pureView : ¬ raises obs) :
    raises (inspectPolicy obs yes no) → raises yes ∨ raises no := by
  rcases obs with ⟨t,o⟩
  rcases o with (_ | _) | e | f | _ <;> simp_all [inspectPolicy,raises,next]

-- An earlier successful arm must return before forcing a later view.
def early (winner : Run E F A) (later : Run E F Bool) : Run E F A :=
  select [row (pureRun (some ())) (fun _ => pureRun true) (fun _ => winner)]
    (inspectPolicy later winner winner)
def hoist (winner : Run E F A) (later : Run E F Bool) : Run E F A :=
  next later (fun _ => winner)

theorem order (winner : Run E F A) (later : Run E F Bool) :
    early winner later = winner := by
  unfold early pureRun
  rw [selected]
  simp

theorem eagerBreaks (f : F) (a : A) :
    early (pureRun (E:=E) a) ([],.fault f) ≠ hoist (pureRun a) ([],.fault f) := by
  rw [order]
  simp [hoist,pureRun,next]

-- Moving a wildcard from a handler to a data match can make a later
-- fault alternative structurally redundant.
def broken : Test Unit := .named .fault 1 (fun _ => true)
#guard gap true .any broken (.tag .fault 1) ()
#guard !gap false .any broken (.tag .fault 1) ()
#guard !gap true policy .any (.tag .expected 7) true
#guard !gap true policy .any .foreign false
#guard gap true retry .any .foreign false
#guard gated (Sum.inr 1 : Thrown Nat Nat) (fun _ => ([],.fault 2))
  (pureRun 100) (pureRun 200) == ([],.fault 1)
#guard gated (Sum.inl 1 : Thrown Nat Nat) (fun _ => ([],.fault 2))
  (pureRun 100) (pureRun 200) == ([],.fault 2)
#guard early (pureRun (E:=Nat) (F:=Nat) 300) ([],.diverged) == ([],.ret 300)
#guard hoist (pureRun (E:=Nat) (F:=Nat) 300) ([],.diverged) == ([],.diverged)

-- Mixed-channel binder: admitted when an explicit alternative asks,
-- yet bare rethrow needs stronger evidence on every path.
open Binders in
def mixed : Binders.Pat := .alt (.alias .faults 0) (.var 0)
#guard Binders.asks mixed && !Binders.licensed 0 mixed
#guard Binders.run true (.exn .fault 7 (.plain 0)) mixed ==
  some [(0, .exn .fault 7 (.plain 0))]
#guard Binders.run true (.exn .expected 7 (.plain 0)) mixed ==
  some [(0, .exn .expected 7 (.plain 0))]
end Policies
