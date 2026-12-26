import Patterns.Bindings.Binding
namespace Returned
open Check BindingGate Binding Ordered

-- A finite shape arrives directly or through a pure view. Alternative
-- tests can bind the same name at the same position. No totality premise.
inductive P where
  | test (accept : Test)
  | bind (id : Nat)
  | both (p q : P)
  | alt (p q : P)

def code : P → Pat Trace
  | .test f => .test (fun z => .done (f z))
  | .bind i => .bind i
  | .both p q => .both (code p) (code q)
  | .alt p q => .alt (code p) (code q)

def wins : P → Test
  | .test f => f
  | .bind _ => fun _ => true
  | .both p q => fun z => wins p z && wins q z
  | .alt p q => fun z => wins p z || wins q z

theorem normal (p : P) (w : World Trace) (z : Trace) (env : Env Trace) :
    ∃ r, tryPat w z env (code p) = .done r ∧ r.isSome = wins p z := by
  induction p generalizing env with
  | test f => cases h : f z <;> simp [code,wins,tryPat,Views.thenDo,h]
  | bind => simp [code,wins,tryPat]
  | both p q hp hq =>
    obtain ⟨_|e,hit,r⟩ := hp env
    · simp [code,wins,tryPat,hit,Views.thenDo,← r]
    · obtain ⟨result,next,ok⟩ := hq e
      exact ⟨result,by simp [code,tryPat,hit,Views.thenDo,next],by simp [← r,wins,ok]⟩
  | alt p q hp hq =>
    obtain ⟨_|e,hit,r⟩ := hp env
    · obtain ⟨result,next,ok⟩ := hq env
      exact ⟨result,by simp [code,tryPat,hit,Views.thenDo,next],by simp [← r,wins,ok]⟩
    · simp [code,wins,tryPat,hit,Views.thenDo,← r]

def allowed (k : Visible.Shape → Bool) (f : Form) : Outcome Trace → Prop
  | .done z => ∃ x : Value k f, trace f x = z
  | _ => True

theorem via (p : P) (w : World Trace) (i : Nat) :
    Safe (tryPat w w.root [] (.via i (code p))) ↔
      ∀ z, w.view i w.root = .done z → wins p z := by
  cases e : w.view i w.root with
  | done z =>
    obtain ⟨_|env,h,r⟩ := normal p w z [] <;>
      simp [Safe,tryPat,Views.thenDo,e,h,← r]
  | _ => simp [Safe,tryPat,Views.thenDo,e]

theorem exactly (k : Visible.Shape → Bool) (f : Form) (p : P) :
    accepts k ⟨f,wins p⟩ ↔ ∀ (w : World Trace) (i : Nat),
      allowed k f (w.view i w.root) → Safe (tryPat w w.root [] (.via i (code p))) := by
  rw [complete]
  constructor
  · intro h w i ok
    rw [via]
    intro z hz
    rw [hz] at ok
    obtain ⟨x,rfl⟩ := ok
    exact h x
  · intro h x
    let z := trace f x
    let w : World Trace := ⟨z,fun _ _ => none,fun _ _ => .done z⟩
    exact (via p w 0).mp (h w 0 ⟨x,rfl⟩) z rfl
end Returned
