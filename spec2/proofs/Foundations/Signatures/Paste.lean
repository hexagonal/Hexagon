import Foundations.Signatures.Brackets
namespace Short.Print
open Tok

-- Use a bound from the input tokens alone.
theorem sufficient (t : Ty k) : depth t ≤ 2 * (write t).length + 2 := by
  induction t with
  | var k n => cases k <;> simp [depth,write]
  | tuple t ih =>
    simp only [depth]
    cases t with
    | stop => decide
    | _ => simp only [write,List.length_append,List.length_cons,List.length_nil] at *; omega
  | _ => simp only [depth,write,List.length_append,List.length_cons,List.length_nil] at *; omega

theorem enough (ws : List Want) : budget ws ≤ 2 * (entries ws).length + 2 := by
  induction ws with
  | nil => decide
  | cons w ws ih =>
    have h := sufficient w.target
    rw [entries,budget]
    cases ws with
    | nil =>
      simp only [budget,List.isEmpty,ite_true,List.length_append,List.length_cons,List.length_nil]
      omega
    | cons v vs =>
      simp only [List.isEmpty,Bool.false_eq_true,ite_false,List.length_append,List.length_cons,
        List.length_nil]
      omega

def compile (fixed : List Key) (h : Header) (ts : Stream) :=
  reRead fixed h.args h.result (2 * ts.length + 2) ts

-- No original requirement list available to the decoder.
theorem fromTokens {fixed : List Key} {h : Header} {ks : List Key}
    (ok : bound fixed h = true) (decl : Explicit fixed h ks) (rest : Stream) :
    ∃ actual, ks.Perm actual ∧ compile fixed {h with wants := []}
      (brackets h.wants ++ lp :: rest) = some (actual,h,lp :: rest) := by
  apply paste ok decl
  have q := enough h.wants
  rw [List.length_append]
  unfold brackets
  split
  · next e => simp [List.isEmpty_iff.mp e,budget]
  · simp only [List.length_cons]; omega

theorem lostName {fixed : List Key} {h : Header} (bad : bound fixed h = false)
    (rest : Stream) :
    reRead fixed h.args h.result (budget h.wants) (brackets h.wants ++ lp :: rest) = none := by
  unfold reRead
  rw [bracketsRound _ _ _ (Nat.le_refl _)]
  simp [bad]
end Short.Print
