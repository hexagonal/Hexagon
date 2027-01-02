import EffectInference.Bounds
namespace Dep.Param
open Dep.Recur
variable {n k : Nat}

-- Each edge, including one inside an argument expression, stays inside
-- the receiving domain when evaluated under the published summaries.
def closed (s : Sol n k) (dom : Fin k → Env n) (x : Env n) : Term n k n → Prop
  | .prim _ | .invoke _ => True
  | .seq l r => closed s dom x l ∧ closed s dom x r
  | .call j args =>
      Slots.le (fun i => eval s (args i) x) (dom j) ∧ ∀ i, closed s dom x (args i)

def underCaps (dom : Fin k → Env n) (u s : Sol n k) :=
  ∀ j x, Slots.le x (dom j) → u j x → s j x

theorem compareAt (s u : Sol n k) (dom : Fin k → Env n) (a : AllAdd s)
    (h : underCaps dom u s) (x : Env n) (p : Term n k n) (legal : closed s dom x p) :
    eval u p x → eval s p x := by
  induction p with
  | prim _ | invoke _ => exact id
  | seq l r ih ij =>
    rw [closed] at legal
    intro v
    exact Bool.or_eq_true_iff.mpr ((Bool.or_eq_true_iff.mp v).imp (ih legal.1) (ij legal.2))
  | call j args ih =>
    rw [closed] at legal
    have le : Slots.le (fun i => eval u (args i) x) (fun i => eval s (args i) x) :=
      fun i => ih i (legal.2 i)
    intro v
    exact monotone _ (a j) _ _ le (h j _ (fun i b => legal.1 i (le i b)) v)

-- Applies to the mixed solution with written result arrows. Outside a
-- declared input domain a body has no obligation to fit the publication.
theorem onDomain (g : Group n k) (s : Sol n k) (dom : Fin k → Env n)
    (a : AllAdd s) (safe : ∀ j x, Slots.le x (dom j) → closed s dom x (g j))
    (fits : underCaps dom (step g s) s) : underCaps dom (solve g) s := by
  have bound (t : Nat) : underCaps dom (iter g t) s := by
    induction t with
    | zero => intro j x _ v; contradiction
    | succ t ih =>
      intro j x le v
      exact fits j x le (compareAt _ _ _ a ih x _ (safe j x le) v)
  exact bound _

def held : Group 1 1 := fun _ => .seq (.invoke 0) (.call 0 fun _ => .invoke 0)
def hush : Sol 1 1 := fun _ _ => false
theorem strictDifference :
    underCaps (fun _ => zero) (step held hush) hush ∧
    ¬ Le (step held hush) hush := by
  constructor
  · intro j x le v
    exact (Bool.or_eq_true_iff.mp v).elim (le 0) id
  · exact fun h => Bool.false_ne_true (h 0 allOn rfl)
end Dep.Param

namespace Dep.Param
open Dep.Recur
variable {n k b : Nat}

-- A written limit applies to every permitted substitution. Make a
-- probe row for silence and one per coordinate, enabled by its cap.
def probe (caps : Fin n → Code b) (o : Option (Fin n)) (i : Fin n) : Code b :=
  if o = some i then caps i else ⟨false,zero⟩
def samples (caps : Fin n → Code b) (l r : E n b k) :=
  (none :: (List.finRange n).map some).map fun o => Test.mk (probe caps o) l r

theorem probes (g : G n b k) (caps : Fin n → Code b) (l r : E n b k) (p : Env b) :
    legal g (samples caps l r) p ↔
      ∀ x, Slots.le x (fun i => (caps i).run p) →
        eval (solve (frozen g p)) (freeze p l) x →
        eval (solve (frozen g p)) (freeze p r) x := by
  let s := solve (frozen g p)
  let f := eval s (freeze p l)
  let h := eval s (freeze p r)
  have af : Additive f := Recur.additive _ (iterAdd _ _) _
  have ah : Additive h := Recur.additive _ (iterAdd _ _) _
  have atZero : (fun i => (probe caps none i).run p) = zero := by
    funext i; simp [probe,Code.run,zero]
  constructor
  · intro ok x le v
    have use (o : Option (Fin n)) (m : o ∈ none :: (List.finRange n).map some) :
        f (fun i => (probe caps o i).run p) → h (fun i => (probe caps o i).run p) :=
      ok _ (List.mem_map_of_mem m)
    have a : (encode f).run x := by rw [reconstruct _ af]; exact v
    rcases (run_iff _ _).mp a with base|⟨i,t,on⟩
    · have z := use none (by simp)
      rw [atZero] at z
      exact monotone _ ah zero x (by simp [zero]) (z base)
    · have q := use (some i) (by simp)
      have eq : (fun j => (probe caps (some i) j).run p) = single i := by
        funext j
        by_cases e : i = j
        · subst j; simp [probe,single,le i on]
        · apply Bool.eq_iff_iff.mpr; simp [probe,e,run_iff,zero,single]
      rw [eq] at q
      have src : f (single i) := (Bool.and_eq_true _ _).mp t |>.2
      exact monotone _ ah _ _ (by intro j w; simp [single] at w; subst j; exact on) (q src)
  · intro ok t m
    obtain ⟨o,_,rfl⟩ := List.mem_map.mp m
    apply ok
    intro i
    by_cases e : o = some i
    · simp [probe,e]
    · simp [probe,e,Code.run,zero]
end Dep.Param
